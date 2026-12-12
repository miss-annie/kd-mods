/**
 * KDAnnieMods - Progressive Multi-Stage Bondage Engine
 */

import { BondageChannel, RestraintStage } from './types';
import { AnnieConfig, getRestraintSize, logDebug } from './config';
import { getVulnerabilityScore, calculateStageTurns } from './vulnerability';
import { awardBondageXP, awardEscapeXP, getAnnieSkills } from './skills';
import { getMindsetModifiers } from './goddess';
import { checkSprintSlip } from './dice';
import {
	getEnemyDisplayName,
	getLockDisplayName,
	getRestraintDisplayNameText,
	resolveRestraintDef,
	withIndefiniteArticle
} from './displayNames';

export interface ChannelStartOptions {
	applyVariant?: any;
	keep?: boolean;
	source?: BondageChannel['source'];
	startStage?: 'apply' | 'tighten' | 'lock';
}

/**
 * Global map of active bondage channels: channelId -> BondageChannel
 */
export function getActiveChannels(): Record<string, BondageChannel> {
	if (typeof KDGameData !== 'undefined') {
		if (!KDGameData.AnnieChannels) {
			KDGameData.AnnieChannels = {};
		}
		return KDGameData.AnnieChannels;
	}
	return {};
}

/**
 * Finds the first active bondage channel owned by a given attacker (e.g. a jail guard).
 */
export function findActiveChannelByAttacker(attackerId: number, restraintName?: string): BondageChannel | null {
	const channels = getActiveChannels();
	for (const key of Object.keys(channels)) {
		const ch = channels[key];
		if (!ch || ch.attackerId !== attackerId) continue;
		if (restraintName && ch.restraintName !== restraintName) continue;
		return ch;
	}
	return null;
}

/**
 * Clears active combat/non-guard channels when transitioning into jail custody.
 */
export function clearNonGuardChannelsOnJail(): number {
	const channels = getActiveChannels();
	let cleared = 0;
	for (const key of Object.keys(channels)) {
		const ch = channels[key];
		if (ch && ch.source !== 'guard' && ch.source !== 'uniform') {
			delete channels[key];
			cleared++;
		}
	}
	return cleared;
}

/**
 * Start or resume a multi-stage bondage channel for an attacker against a target
 */
export function startOrAdvanceChannel(
	attacker: any,
	target: any,
	restraint: any,
	lockType: string,
	faction?: string,
	options?: ChannelStartOptions
): void {
	const channels = getActiveChannels();
	const attackerId = attacker ? attacker.id : -1;
	const targetId = target ? target.id : -1;

	// Keep combat/guard enemies committed to an in-progress restraint before starting a different one.
	// This prevents hybrid/multi-restraint enemies (e.g. Flame Witch) from alternating between restraints
	// or abandoning Stage 2/3 tightening/locking once Stage 1 occupies the slot.
	if (attackerId >= 0) {
		const activeForAttacker = findActiveChannelByAttacker(attackerId);
		if (activeForAttacker && activeForAttacker.restraintName !== restraint.name) {
			if (activeForAttacker.stage !== 'apply' && !findWornItem(activeForAttacker.restraintName)) {
				delete channels[activeForAttacker.channelId];
			} else {
				const existingDef = resolveRestraintDef(activeForAttacker.restraintName);
				advanceChannel(activeForAttacker, attacker, target, existingDef);
				return;
			}
		}
	}

	const channelKey = `${attackerId}_${restraint.name}`;

	let channel = channels[channelKey];
	const size = getRestraintSize(restraint);
	const targetVuln = getVulnerabilityScore(target || KinkyDungeonPlayerEntity);
	const skills = getAnnieSkills();
	const binderLevel = attackerId === -1 ? skills.bondageLevel : (attacker?.Enemy?.power || 1);
	const isLockable = typeof KinkyDungeonIsLockable !== 'function' || KinkyDungeonIsLockable(restraint);
	const resolvedLockType = isLockable ? (lockType || restraint.DefaultLock || '') : '';

	// If no channel exists, initiate at requested start stage (defaults to Stage 1 Apply / Fit)
	if (!channel) {
		const isPlayerBinder = attackerId === -1;
		const isSelf = attackerId === targetId;
		const initialStage = options?.startStage || 'apply';
		const initialTurns = calculateStageTurns(initialStage, size, targetVuln, binderLevel, restraint, isPlayerBinder, isSelf);
		channel = {
			channelId: channelKey,
			attackerId,
			targetId,
			restraintName: restraint.name,
			stage: initialStage,
			stageProgress: 1, // First action counts
			stageMaxProgress: initialTurns,
			isSelfBondage: attackerId === targetId,
			lockType: resolvedLockType,
			faction,
			paused: false,
			advancedThisTurn: true,
			stalledTurns: 0,
			itemSize: size,
			applyVariant: options?.applyVariant,
			keep: options?.keep,
			source: options?.source || 'combat'
		};
		channels[channelKey] = channel;

		const enemyName = attacker ? getEnemyDisplayName(attacker, 'An attacker') : (channel.livingName || 'You');
		const restraintName = getRestraintDisplayNameText(restraint.name, restraint);

		logDebug(`Channel started [${channel.channelId}] stage=${initialStage} (${channel.stageProgress}/${channel.stageMaxProgress} turns)`);
		if (channel.stageProgress >= channel.stageMaxProgress) {
			handleStageCompletion(channel, attacker, target || KinkyDungeonPlayerEntity, restraint, restraintName, targetVuln, binderLevel);
			return;
		}
		if (typeof KinkyDungeonSendTextMessage === 'function') {
			const msg = initialStage === 'apply'
				? `${enemyName} begins fitting ${withIndefiniteArticle(restraintName)} onto you...`
				: (initialStage === 'tighten'
					? `${enemyName} begins tightening your ${restraintName}...`
					: `${enemyName} begins locking your ${restraintName}...`);
			KinkyDungeonSendTextMessage(4, msg, '#e7a1ff', 2);
		}
		return;
	}

	// Preserve variant/lock updates on active channels before advancing
	if (options?.applyVariant !== undefined && channel.applyVariant === undefined) {
		channel.applyVariant = options.applyVariant;
	}
	if (!channel.lockType && resolvedLockType) {
		channel.lockType = resolvedLockType;
	}

	// Channel exists: advance progress
	advanceChannel(channel, attacker, target, restraint);
}

/**
 * Starts or advances a Tighten/Lock channel directly for an already-worn unlocked restraint (e.g. jailLockRestraints).
 */
export function startLockOrTightenChannel(
	attacker: any,
	target: any,
	wornItem: any,
	lockType: string,
	faction?: string,
	source: 'combat' | 'guard' | 'uniform' = 'guard'
): void {
	const restraintObj = typeof KDRestraint === 'function' ? (KDRestraint(wornItem) || wornItem) : wornItem;
	if (!restraintObj || !restraintObj.name) return;

	const channels = getActiveChannels();
	const attackerId = attacker ? attacker.id : -1;
	const existing = channels[`${attackerId}_${restraintObj.name}`];
	if (existing) {
		advanceChannel(existing, attacker, target, restraintObj);
		return;
	}

	const startStage: 'tighten' | 'lock' = (wornItem?.tightness || 0) >= 3 ? 'lock' : 'tighten';
	startOrAdvanceChannel(attacker, target, restraintObj, lockType, faction, { source, startStage });
}

let _bypassLivingCollarAddHook = false;

export function isBypassingLivingCollarAddHook(): boolean {
	return _bypassLivingCollarAddHook;
}

/**
 * Latches a living / suicide-on-bind restraint (or Living Collar spread) loosely onto the player
 * (single slot, tightness 0, unlocked) and starts an autonomous self-tightening (and optional self-locking) channel.
 */
export function startLivingRestraintChannel(
	enemy: any,
	target: any,
	restraint: any,
	lockType: string,
	faction?: string,
	applyVariant?: any,
	keep?: boolean,
	extra?: { sourceCollarName?: string; livingName?: string }
): boolean {
	if (!restraint || !restraint.name) return false;

	const targetEntity = target || KinkyDungeonPlayerEntity;
	const livingName = extra?.livingName || getEnemyDisplayName(enemy, 'A living restraint');
	const restraintName = getRestraintDisplayNameText(restraint.name, restraint);

	// Equip immediately onto the single slot with tightness 0 and unlocked
	if (typeof KinkyDungeonAddRestraintIfWeaker === 'function') {
		_bypassLivingCollarAddHook = true;
		try {
			KinkyDungeonAddRestraintIfWeaker(
				restraint,
				0,
				true,
				'',
				keep ?? false,
				false,
				undefined,
				faction,
				false,
				applyVariant
			);
		} finally {
			_bypassLivingCollarAddHook = false;
		}
	}

	const worn = findWornItem(restraint.name);
	if (worn) {
		worn.tightness = 0;
		worn.lock = '';
		tagRestraintProvenance(worn, `living_${livingName}`, false);
	} else if (typeof KinkyDungeonAddRestraintIfWeaker === 'function') {
		// Could not equip (slot blocked/stronger item worn)
		return false;
	}

	const channels = getActiveChannels();
	const channelKey = `living_${restraint.name}`;
	const size = getRestraintSize(restraint);
	const targetVuln = getVulnerabilityScore(targetEntity);
	const binderLevel = enemy?.Enemy?.power || 1;
	const tightenTurns = calculateStageTurns('tighten', size, targetVuln, binderLevel, restraint, false);

	channels[channelKey] = {
		channelId: channelKey,
		attackerId: -2,
		targetId: -1,
		restraintName: restraint.name,
		stage: 'tighten',
		stageProgress: 0,
		stageMaxProgress: tightenTurns,
		isSelfBondage: false,
		lockType: lockType || '',
		faction,
		keep,
		applyVariant,
		source: 'living',
		livingName,
		sourceCollarName: extra?.sourceCollarName,
		paused: false,
		advancedThisTurn: true, // Grace tick right after latching so Annie gets 1 turn to react
		stalledTurns: 0,
		itemSize: size
	};

	awardChannelStageXP(channels[channelKey], 20, restraint);
	logDebug(`Living restraint [${channelKey}] latched loosely (tighten=${tightenTurns} turns, lock=${lockType || 'none'}, collar=${extra?.sourceCollarName || 'none'}).`);
	if (typeof KinkyDungeonSendTextMessage === 'function') {
		const msg = extra?.sourceCollarName
			? `Your ${livingName} spreads ${withIndefiniteArticle(restraintName)} loosely onto you!`
			: `${livingName} latches loosely onto you!`;
		KinkyDungeonSendTextMessage(5, msg, '#ffaa44', 2);
	}
	return true;
}

/**
 * Halts any active Stage 2 tightening channels on a restraint once it becomes locked while still loose.
 */
export function stopTighteningChannelsOnRestraint(restraint: any): number {
	const name = restraint?.name;
	if (!name) return 0;
	const channels = getActiveChannels();
	let stopped = 0;

	for (const key of Object.keys(channels)) {
		const ch = channels[key];
		if (!ch || ch.restraintName !== name || ch.stage !== 'tighten') continue;
		delete channels[key];
		stopped++;
		logDebug(`Channel [${ch.channelId}] tightening halted — restraint ${name} was locked while loose.`);
	}
	return stopped;
}

/**
 * Starts an autonomous Stage 3 living-lock channel on a single randomly selected unlocked restraint.
 */
export function startLivingLockChannel(
	enemy: any,
	target: any,
	wornItem: any,
	lockType: string,
	extra?: { sourceCollarName?: string; livingName?: string }
): boolean {
	if (!wornItem || !wornItem.name || wornItem.lock || !lockType) return false;

	const targetEntity = target || KinkyDungeonPlayerEntity;
	const restraintObj = typeof KDRestraint === 'function' ? (KDRestraint(wornItem) || wornItem) : wornItem;
	const livingName = extra?.livingName || getEnemyDisplayName(enemy, 'A living lock');
	const restraintName = getRestraintDisplayNameText(wornItem.name, restraintObj);

	const channels = getActiveChannels();
	const channelKey = `living_lock_${wornItem.name}`;
	if (channels[channelKey]) return true;

	const size = getRestraintSize(restraintObj);
	const targetVuln = getVulnerabilityScore(targetEntity);
	const binderLevel = enemy?.Enemy?.power || 1;
	const lockTurns = calculateStageTurns('lock', size, targetVuln, binderLevel, restraintObj, false);

	channels[channelKey] = {
		channelId: channelKey,
		attackerId: -2,
		targetId: -1,
		restraintName: wornItem.name,
		stage: 'lock',
		stageProgress: 0,
		stageMaxProgress: lockTurns,
		isSelfBondage: false,
		lockType,
		source: 'living',
		livingName,
		sourceCollarName: extra?.sourceCollarName,
		paused: false,
		advancedThisTurn: true, // Grace tick right after latching so Annie gets 1 turn to react
		stalledTurns: 0,
		itemSize: size
	};

	logDebug(`Living lock [${channelKey}] latched onto ${wornItem.name} (lock=${lockType}, turns=${lockTurns}).`);
	if (typeof KinkyDungeonSendTextMessage === 'function') {
		const lockName = getLockDisplayName(lockType);
		const msg = extra?.sourceCollarName
			? `Your ${livingName} begins forming ${withIndefiniteArticle(lockName)} on your ${restraintName}!`
			: `${livingName} clings to your ${restraintName}, working its clasp shut!`;
		KinkyDungeonSendTextMessage(5, msg, '#ff9944', 2);
	}
	return true;
}

/**
 * Allows a sprinting target to shake off a loosely-fitted Stage 2 restraint before it is tightened.
 */
export function attemptSprintSlipLooseStage2(isSprinting: boolean): boolean {
	if (!isSprinting) return false;

	const channels = getActiveChannels();
	const skills = getAnnieSkills();

	for (const key of Object.keys(channels)) {
		const channel = channels[key];
		if (!channel || channel.stage !== 'tighten' || channel.paused) continue;

		const worn = findWornItem(channel.restraintName);
		if (!worn || worn.lock || (worn.tightness || 0) > 1) continue;

		const restraintObj = resolveRestraintDef(channel.restraintName, worn);
		const enemy = channel.attackerId !== -1 && typeof KinkyDungeonEntities !== 'undefined'
			? KinkyDungeonEntities.find(e => e.id === channel.attackerId)
			: null;
		const binderLevel = channel.attackerId === -1 ? skills.bondageLevel : (enemy?.Enemy?.power || 1);
		const progressRatio = channel.stageProgress / Math.max(1, channel.stageMaxProgress);

		const res = checkSprintSlip(skills.escapeLevel, binderLevel, progressRatio, true, restraintObj, true);
		if (res.success) {
			if (typeof KinkyDungeonRemoveRestraintSpecific === 'function') {
				KinkyDungeonRemoveRestraintSpecific(worn, true);
			}
			delete channels[key];

			const restraintName = typeof KDGetRestraintName === 'function' && restraintObj ? KDGetRestraintName(restraintObj) : channel.restraintName;
			awardEscapeXP(20, false, false, restraintObj);

			if (AnnieConfig.features.paroleStealthSlip && typeof KDGameData !== 'undefined' && KDGameData?.PrisonerState === 'parole') {
				if (typeof KinkyDungeonSetFlag === 'function') {
					KinkyDungeonSetFlag('annieStealthSlip', AnnieConfig.prison.parole.stealthSlipDuration);
				}
				if (enemy) {
					enemy.playWithPlayerCD = Math.max(enemy.playWithPlayerCD || 0, AnnieConfig.prison.parole.cooldownTurns);
				}
			}

			logDebug(`Sprint slip Stage 2 succeeded for ${restraintName} (Roll ${res.roll} vs DC ${res.dc})`);
			if (typeof KinkyDungeonSendTextMessage === 'function') {
				KinkyDungeonSendTextMessage(
					5,
					`You burst into a sprint, shaking off the loose ${restraintName} before it can be tightened!`,
					'#88ff88',
					2
				);
			}
			return true;
		}
	}

	return false;
}

/**
 * Advances a single channel step
 */
function advanceChannel(channel: BondageChannel, attacker: any, target: any, restraint?: any): void {
	const targetEntity = target || KinkyDungeonPlayerEntity;
	const restraintObj = restraint || resolveRestraintDef(channel.restraintName);
	const restraintName = getRestraintDisplayNameText(channel.restraintName, restraintObj);
	const enemyName = attacker ? getEnemyDisplayName(attacker, 'An attacker') : (channel.livingName || 'You');
	const targetVuln = getVulnerabilityScore(targetEntity);
	const skills = getAnnieSkills();
	const binderLevel = channel.attackerId === -1 ? skills.bondageLevel : (attacker?.Enemy?.power || 1);

	channel.stageProgress += 1;
	if (channel.source !== 'living') {
		channel.advancedThisTurn = true;
	}
	channel.stalledTurns = 0;

	// Check if current stage completed
	if (channel.stageProgress >= channel.stageMaxProgress) {
		handleStageCompletion(channel, attacker, targetEntity, restraintObj, restraintName, targetVuln, binderLevel);
	} else {
		logDebug(`Channel progress [${channel.channelId}] stage=${channel.stage} (${channel.stageProgress}/${channel.stageMaxProgress})`);
		if (typeof KinkyDungeonSendTextMessage === 'function') {
			let msg: string;
			if (channel.source === 'living') {
				if (channel.stage === 'tighten') {
					msg = `Your ${restraintName} pulls tighter around you...`;
				} else if (channel.sourceCollarName) {
					const lockName = getLockDisplayName(channel.lockType);
					msg = `Your ${enemyName} keeps forming ${withIndefiniteArticle(lockName)} on your ${restraintName}...`;
				} else if (channel.channelId.startsWith('living_lock_')) {
					msg = `${enemyName} keeps working its clasp shut on your ${restraintName}...`;
				} else {
					msg = `Your ${restraintName} works its clasp shut...`;
				}
			} else if (channel.stage === 'apply') {
				msg = `${enemyName} keeps fitting ${restraintName} onto you...`;
			} else if (channel.stage === 'tighten') {
				msg = `${enemyName} keeps tightening your ${restraintName}...`;
			} else {
				msg = `${enemyName} keeps working the lock on your ${restraintName}...`;
			}
			KinkyDungeonSendTextMessage(3, msg, '#ffcc66', 1);
		}
	}
}

/**
 * Awards stage completion XP based on whether the player is the binder or learning through Ghost submission
 */
export function awardChannelStageXP(channel: BondageChannel, baseXP: number, restraintObj: any): void {
	if (channel.attackerId === -1) {
		awardBondageXP(baseXP, channel.isSelfBondage, false, restraintObj);
		return;
	}
	// When bound by an enemy, Ghost (Submission) grants intimate insight into how restraints are applied
	const mindset = getMindsetModifiers();
	const passiveRatio = 0.15 + mindset.ghostMod * 0.10;
	awardBondageXP(Math.round(baseXP * passiveRatio), false, true, restraintObj);
}

/**
 * Handle transitions between stages
 */
function handleStageCompletion(
	channel: BondageChannel,
	attacker: any,
	targetEntity: any,
	restraintObj: any,
	restraintName: string,
	targetVuln: number,
	binderLevel: number
): void {
	const enemyName = attacker ? getEnemyDisplayName(attacker, 'An attacker') : (channel.livingName || 'You');
	const channels = getActiveChannels();
	const isPlayerBinder = channel.attackerId === -1;

	if (channel.stage === 'apply') {
		// Stage 1 (Apply) complete: Physically equip the restraint with tightness 0 and no lock!
		if (typeof KinkyDungeonAddRestraintIfWeaker === 'function' && restraintObj) {
			const securityEnemy = attacker && attacker.id !== -1
				? attacker
				: (typeof KinkyDungeonJailGuard === 'function' ? KinkyDungeonJailGuard() : undefined);
			const deepFlag = typeof KinkyDungeonStatsChoice !== 'undefined' && typeof KinkyDungeonStatsChoice.has === 'function' && KinkyDungeonStatsChoice.has('MagicHands') ? true : undefined;
			const keepFlag = channel.keep !== undefined ? channel.keep : true;

			const added = KinkyDungeonAddRestraintIfWeaker(
				restraintObj,
				0,
				true,
				'',
				keepFlag,
				false,
				undefined,
				channel.faction,
				deepFlag,
				undefined,
				securityEnemy,
				false,
				undefined,
				undefined,
				undefined,
				channel.applyVariant
			);
			if (added === 0 || added === false) {
				delete channels[channel.channelId];
				if (typeof KinkyDungeonSendTextMessage === 'function') {
					KinkyDungeonSendTextMessage(
						4,
						`${enemyName} could not fit ${restraintName} over existing restraints.`,
						'#bbbbbb',
						2
					);
				}
				return;
			}
		}

		// Stamp provenance on worn item
		const appliedBy = channel.attackerId === -1
			? 'player'
			: ((channel.source === 'guard' || channel.source === 'uniform') ? `guard_${channel.attackerId}` : `enemy_${channel.attackerId}`);
		tagRestraintProvenance(channel.restraintName, appliedBy, channel.isSelfBondage);

		// Award Stage 1 XP
		awardChannelStageXP(channel, 20, restraintObj);

		logDebug(`Stage 1 (apply) complete for [${channel.channelId}]`);
		if (typeof KinkyDungeonSendTextMessage === 'function') {
			KinkyDungeonSendTextMessage(
				5,
				`${enemyName} slips ${withIndefiniteArticle(restraintName)} loosely onto you!`,
				'#ffaa44',
				2
			);
		}

		// Transition to Stage 2: Tighten
		channel.stage = 'tighten';
		channel.stageProgress = 0;
		channel.advancedThisTurn = true;
		channel.stalledTurns = 0;
		channel.stageMaxProgress = calculateStageTurns('tighten', channel.itemSize, targetVuln, binderLevel, restraintObj, isPlayerBinder);

	} else if (channel.stage === 'tighten') {
		// Stage 2 (Tighten) complete: Verify worn item is still present, then increase tightness
		const worn = findWornItem(channel.restraintName);
		if (!worn) {
			delete channels[channel.channelId];
			if (typeof KinkyDungeonSendTextMessage === 'function') {
				KinkyDungeonSendTextMessage(
					4,
					`${restraintName} was removed before it could be tightened!`,
					'#88ff88',
					2
				);
			}
			return;
		}
		worn.tightness = 5;

		// Award Stage 2 XP
		awardChannelStageXP(channel, 35, restraintObj);

		logDebug(`Stage 2 (tighten) complete for [${channel.channelId}]`);
		if (typeof KinkyDungeonSendTextMessage === 'function') {
			const msg = channel.source === 'living'
				? `Your ${restraintName} cinches down tightly around you!`
				: `${enemyName} pulls your ${restraintName} tight!`;
			KinkyDungeonSendTextMessage(5, msg, '#ff5555', 2);
		}

		// Transition to Stage 3: Lock (only if lock specified and item is lockable), else finish
		const canLock = Boolean(channel.lockType) && (typeof KinkyDungeonIsLockable !== 'function' || !restraintObj || KinkyDungeonIsLockable(restraintObj));
		if (canLock) {
			channel.stage = 'lock';
			channel.stageProgress = 0;
			if (channel.source !== 'living') {
				channel.advancedThisTurn = true;
			}
			channel.stalledTurns = 0;
			channel.stageMaxProgress = calculateStageTurns('lock', channel.itemSize, targetVuln, binderLevel, restraintObj, isPlayerBinder);
		} else {
			delete channels[channel.channelId];
		}

	} else if (channel.stage === 'lock') {
		// Stage 3 (Lock) complete: Verify worn item is still present, then affix the lock cleanly
		const worn = findWornItem(channel.restraintName);
		if (!worn) {
			delete channels[channel.channelId];
			if (typeof KinkyDungeonSendTextMessage === 'function') {
				KinkyDungeonSendTextMessage(
					4,
					`${restraintName} was removed before it could be locked!`,
					'#88ff88',
					2
				);
			}
			return;
		}
		if (typeof KinkyDungeonLock === 'function') {
			KinkyDungeonLock(worn, channel.lockType);
		} else {
			worn.lock = channel.lockType;
		}

		// If locked while loose, halt any remaining tightening channels on this restraint
		const wasLoose = (worn.tightness || 0) <= 1;
		const haltedTighten = wasLoose ? stopTighteningChannelsOnRestraint(worn) : 0;

		// Award Stage 3 XP
		awardChannelStageXP(channel, 45, restraintObj);

		logDebug(`Stage 3 (lock) complete for [${channel.channelId}] with lock=${channel.lockType} (wasLoose=${wasLoose}, haltedTighten=${haltedTighten})`);
		if (typeof KinkyDungeonSendTextMessage === 'function') {
			const lockName = withIndefiniteArticle(getLockDisplayName(channel.lockType));
			let msg: string;
			if (channel.source === 'living') {
				if (channel.sourceCollarName) {
					msg = wasLoose && haltedTighten > 0
						? `*CLICK!* Your ${enemyName} seals your loose ${restraintName} with ${lockName} — it can no longer tighten!`
						: `*CLICK!* Your ${enemyName} seals your ${restraintName} with ${lockName}!`;
				} else if (channel.channelId.startsWith('living_lock_')) {
					msg = wasLoose && haltedTighten > 0
						? `*CLICK!* ${enemyName} snaps ${lockName} onto your loose ${restraintName} — it can no longer tighten!`
						: `*CLICK!* ${enemyName} snaps ${lockName} onto your ${restraintName}!`;
				} else {
					msg = wasLoose && haltedTighten > 0
						? `*CLICK!* Your loose ${restraintName} snaps shut with ${lockName} — it can no longer tighten!`
						: `*CLICK!* Your ${restraintName} snaps shut with ${lockName}!`;
				}
			} else {
				msg = wasLoose && haltedTighten > 0
					? `*CLICK!* ${enemyName} locks your loose ${restraintName} with ${lockName} — it can no longer tighten!`
					: `*CLICK!* ${enemyName} locks your ${restraintName} with ${lockName}!`;
			}
			KinkyDungeonSendTextMessage(
				6,
				msg,
				wasLoose && haltedTighten > 0 ? '#88ffcc' : '#ff2222',
				3
			);
		}

		// Finished! Remove channel
		delete channels[channel.channelId];
	}
}

/**
 * Finds a currently worn restraint item by name (including dynamicLink nested items)
 */
export function findWornItem(restraintName: string): any {
	const matchesItem = (r: any) => r && (r.name === restraintName || (typeof KDRestraint === 'function' && KDRestraint(r) && KDRestraint(r).name === restraintName));

	if (typeof KinkyDungeonAllRestraintDynamic === 'function') {
		const entries = KinkyDungeonAllRestraintDynamic();
		for (const entry of entries) {
			const item = entry?.item || entry;
			if (matchesItem(item)) return item;
		}
	}

	if (typeof KinkyDungeonAllRestraint !== 'function') return null;
	const worn = KinkyDungeonAllRestraint();
	return worn.find(matchesItem) || null;
}

/**
 * Stamps provenance metadata onto a worn restraint
 */
export function tagRestraintProvenance(restraintName: string, appliedBy: string, isSelfBondage: boolean): void {
	const worn = findWornItem(restraintName);
	if (worn) {
		worn.annieData = {
			appliedBy,
			isSelfBondage,
			dangerLevel: 1
		};
	}
}

function getRestraintDisplayName(restraintName: string): { restraintObj: any; displayName: string } {
	const restraintObj = resolveRestraintDef(restraintName);
	const displayName = getRestraintDisplayNameText(restraintName, restraintObj);
	return { restraintObj, displayName };
}

/**
 * Evaluates whether an enemy is unable to advance a bondage channel due to crowd-control / disarm / blind.
 */
function getEnemyChannelInterruptReason(enemy: any, stage: RestraintStage): 'none' | 'incapacitated' | 'blinded' {
	if (!AnnieConfig.features.enemyCounterplay || !enemy) return 'none';
	const disabled =
		(enemy.hp !== undefined && enemy.hp <= 0) ||
		(enemy.stun || 0) > 0 ||
		(enemy.freeze || 0) > 0 ||
		(enemy.sleep || 0) > 0 ||
		(enemy.teleporting || 0) > 0 ||
		(enemy.bindStun || 0) > 0 ||
		(enemy.disarm || 0) > 0 ||
		(typeof KinkyDungeonIsDisabled === 'function' && KinkyDungeonIsDisabled(enemy)) ||
		(typeof KDHelpless === 'function' && KDHelpless(enemy));

	if (disabled) return 'incapacitated';
	if ((enemy.blind || 0) > 0 && stage !== 'apply') return 'blinded';
	return 'none';
}

/**
 * Clears active enemy channels targeting a restraint when Annie breaks or removes that restraint.
 */
export function interruptEnemyChannelByRestraint(restraint: any): number {
	const name = restraint?.name;
	if (!name) return 0;
	const channels = getActiveChannels();
	let count = 0;

	for (const key of Object.keys(channels)) {
		const ch = channels[key];
		if (!ch || ch.attackerId === -1) continue;
		if (ch.restraintName === name) {
			delete channels[key];
			count++;
			logDebug(`Channel [${ch.channelId}] cleared — Annie broke free of ${name}.`);
		}
	}
	return count;
}

/**
 * Interrupts Stage 1 (loose fitting) enemy channels if Annie lands a damaging/staggering blow on that attacker.
 */
export function interruptAttackerStage1OnHit(enemy: any, damage = 0): number {
	if (!AnnieConfig.features.enemyCounterplay || !enemy) return 0;
	if (damage <= 0 && (enemy.stun || 0) <= 0 && (enemy.bindStun || 0) <= 0) return 0;

	const channels = getActiveChannels();
	let count = 0;
	for (const key of Object.keys(channels)) {
		const ch = channels[key];
		if (!ch || ch.attackerId !== enemy.id || ch.stage !== 'apply') continue;

		const { restraintObj, displayName } = getRestraintDisplayName(ch.restraintName);
		delete channels[key];
		count++;
		awardEscapeXP(10, false, false, restraintObj);

		if (typeof KinkyDungeonSendTextMessage === 'function') {
			KinkyDungeonSendTextMessage(
				4,
				`Your strike breaks ${getEnemyDisplayName(enemy)}'s grip before ${displayName} can be slipped on!`,
				'#88ff88',
				2
			);
		}
		logDebug(`Channel [${ch.channelId}] Stage 1 broken on hit against attacker=${enemy.id}.`);
	}
	return count;
}

/**
 * Resolves an active, living enemy on the current floor by entity id.
 */
export function findLivingEnemyById(attackerId: number): any | null {
	if (attackerId < 0) return null;
	if (typeof KinkyDungeonEntities !== 'undefined' && Array.isArray(KinkyDungeonEntities)) {
		const enemy = KinkyDungeonEntities.find(e => e && e.id === attackerId);
		if (!enemy) return null;
		if (enemy.hp !== undefined && enemy.hp <= 0) return null;
		return enemy;
	}
	if (typeof KDLookupID === 'function') {
		const enemy = KDLookupID(attackerId);
		if (!enemy || (enemy.hp !== undefined && enemy.hp <= 0)) return null;
		return enemy;
	}
	return null;
}

/**
 * Immediately clears all enemy bondage channels owned by a removed/killed/captured attacker.
 */
export function clearEnemyChannelsByAttacker(attackerId?: number): number {
	if (typeof attackerId !== 'number' || attackerId < 0) return 0;
	const channels = getActiveChannels();
	let cleared = 0;
	for (const key of Object.keys(channels)) {
		const ch = channels[key];
		if (!ch || ch.attackerId !== attackerId) continue;
		delete channels[key];
		cleared++;
		logDebug(`Channel [${ch.channelId}] cleared — attacker=${attackerId} removed/defeated.`);
	}
	return cleared;
}

/**
 * Returns decay cadence & step amount scaled by Annie's Escape Mastery level.
 */
export function getEnemyChannelDecayRule(escapeLevel: number): { intervalTurns: number; amount: number } {
	const cfg = AnnieConfig.bondage.decay;
	if (escapeLevel <= cfg.noviceMaxLevel) {
		return { intervalTurns: cfg.noviceInterval, amount: cfg.noviceAmount };
	}
	if (escapeLevel <= cfg.practicedMaxLevel) {
		return { intervalTurns: cfg.practicedInterval, amount: cfg.practicedAmount };
	}
	return { intervalTurns: cfg.masterInterval, amount: cfg.masterAmount };
}

function applyChannelDecayIfStalled(
	channel: BondageChannel,
	channels: Record<string, BondageChannel>,
	enemyName: string,
	restraintObj: any,
	restraintName: string,
	isAdjacentAndActive = false
): boolean {
	if (!AnnieConfig.features.attemptDecay || channel.attackerId === -1) return false;

	if (channel.advancedThisTurn !== false) {
		channel.advancedThisTurn = false;
		return false;
	}

	channel.stalledTurns = (channel.stalledTurns || 0) + 1;

	// If the enemy is still standing right next to Annie and unimpeded (e.g. a hybrid caster like Flame Witch
	// weaving a spell between bind turns), allow 1 grace turn before decaying so they aren't stuck in a loop.
	if (isAdjacentAndActive && !channel.paused && channel.stalledTurns < 2) {
		return false;
	}

	const { intervalTurns, amount } = getEnemyChannelDecayRule(getAnnieSkills().escapeLevel);
	if (channel.stalledTurns % Math.max(1, intervalTurns) !== 0) {
		return false;
	}

	channel.stageProgress -= Math.max(1, amount);
	logDebug(
		`Channel [${channel.channelId}] decayed by ${amount} -> progress=${channel.stageProgress}/${channel.stageMaxProgress} (escapeLv=${getAnnieSkills().escapeLevel})`
	);

	if (channel.stageProgress > 0) {
		return false;
	}

	delete channels[channel.channelId];
	awardEscapeXP(5, false, false, restraintObj);

	if (typeof KinkyDungeonSendTextMessage === 'function') {
		const msg = channel.stage === 'apply'
			? `You shake off ${enemyName}'s grip before ${restraintName} can be fitted.`
			: `You ease free of ${enemyName}'s stalled hold on your ${restraintName}.`;
		KinkyDungeonSendTextMessage(2, msg, '#88ff88', 2);
	}
	logDebug(`Channel [${channel.channelId}] stage=${channel.stage} cleared after decaying to 0.`);
	return true;
}

/**
 * Per-turn tick processor to validate attackers, distances, counterplay pauses, and Escape-scaled decay
 */
export function processTurnTickChannels(): void {
	const channels = getActiveChannels();
	const player = KinkyDungeonPlayerEntity;
	if (!player) return;

	for (const key of Object.keys(channels)) {
		const channel = channels[key];
		if (!channel || channel.attackerId === -1) continue;

		// Autonomous living restraints continue tightening/locking themselves while still worn
		if (channel.source === 'living') {
			const worn = findWornItem(channel.restraintName);
			if (!worn) {
				logDebug(`Living restraint channel [${channel.channelId}] cleared — restraint removed.`);
				delete channels[key];
				continue;
			}

			// Collar-linked counterplay: removing the source collar cancels its unfinished living channel; Disenchant pauses it
			if (channel.sourceCollarName) {
				if (!findWornItem(channel.sourceCollarName)) {
					const { displayName: rName } = getRestraintDisplayName(channel.restraintName);
					const collarDisplay = channel.livingName || getRestraintDisplayNameText(channel.sourceCollarName);
					logDebug(`Collar-linked living channel [${channel.channelId}] cancelled — collar ${channel.sourceCollarName} removed.`);
					if (typeof KinkyDungeonSendTextMessage === 'function') {
						KinkyDungeonSendTextMessage(4, `With your ${collarDisplay} removed, your ${rName} goes still!`, '#88ff88', 2);
					}
					delete channels[key];
					continue;
				}
				const disenchanted = typeof KDEntityBuffedStat === 'function' && KDEntityBuffedStat(player, 'Disenchant') > 0;
				if (disenchanted) {
					channel.paused = true;
					continue;
				}
				if (channel.paused) {
					channel.paused = false;
				}
			}

			if (channel.advancedThisTurn) {
				channel.advancedThisTurn = false;
				continue;
			}
			const { restraintObj } = getRestraintDisplayName(channel.restraintName);
			advanceChannel(channel, null, player, restraintObj);
			continue;
		}

		const enemy = findLivingEnemyById(channel.attackerId);
		if (!enemy) {
			// Attacker vanished, defeated, or died: clear all stages cleanly
			logDebug(`Channel [${channel.channelId}] stage=${channel.stage} cleared — attacker no longer present.`);
			delete channels[key];
			continue;
		}

		// Clean up Stage 2/3 channels if the restraint was removed outside struggle (e.g., spell, key, cut)
		// or already fully secured/locked by another source.
		if (channel.stage !== 'apply') {
			const worn = findWornItem(channel.restraintName);
			if (!worn) {
				logDebug(`Channel [${channel.channelId}] stage=${channel.stage} cleared — restraint no longer worn.`);
				delete channels[key];
				continue;
			}
			if (channel.stage === 'lock' && worn.lock) {
				logDebug(`Channel [${channel.channelId}] stage=lock cleared — restraint already locked.`);
				delete channels[key];
				continue;
			}
			if (channel.stage === 'tighten' && worn.lock && (worn.tightness || 0) <= 1) {
				logDebug(`Channel [${channel.channelId}] stage=tighten cleared — restraint locked while loose.`);
				delete channels[key];
				continue;
			}
		}

		const { restraintObj, displayName: restraintName } = getRestraintDisplayName(channel.restraintName);
		const enemyName = getEnemyDisplayName(enemy);
		const interruptReason = getEnemyChannelInterruptReason(enemy, channel.stage);

		if (interruptReason === 'incapacitated' && channel.stage === 'apply') {
			if (typeof KinkyDungeonSendTextMessage === 'function') {
				KinkyDungeonSendTextMessage(
					4,
					`${enemyName} is staggered before ${restraintName} can be fitted!`,
					'#88ff88',
					2
				);
			}
			awardEscapeXP(12, false, false, restraintObj);
			logDebug(`Channel [${channel.channelId}] Stage 1 interrupted — attacker incapacitated.`);
			delete channels[key];
			continue;
		}

		const dist = Math.max(Math.abs(enemy.x - player.x), Math.abs(enemy.y - player.y));
		const obstructed = dist > 1 || interruptReason !== 'none';

		if (obstructed) {
			if (channel.stage === 'apply') {
				// Stage 1 broken by distance! Restraint wasn't fitted yet
				const isParoleStealth = AnnieConfig.features.paroleStealthSlip && typeof KDGameData !== 'undefined' && KDGameData?.PrisonerState === 'parole';

				if (isParoleStealth) {
					if (typeof KinkyDungeonSetFlag === 'function') {
						KinkyDungeonSetFlag('annieStealthSlip', AnnieConfig.prison.parole.stealthSlipDuration);
					} else if (typeof KinkyDungeonFlags !== 'undefined' && typeof KinkyDungeonFlags.set === 'function') {
						KinkyDungeonFlags.set('annieStealthSlip', AnnieConfig.prison.parole.stealthSlipDuration);
					}
					enemy.playWithPlayerCD = Math.max(enemy.playWithPlayerCD || 0, AnnieConfig.prison.parole.cooldownTurns);

					if (typeof KinkyDungeonSendTextMessage === 'function') {
						KinkyDungeonSendTextMessage(
							4,
							`You slip smoothly out of ${enemyName}'s reach before ${restraintName} can be fitted, staying off alert!`,
							'#88ff88',
							2
						);
					}
				} else if (typeof KinkyDungeonSendTextMessage === 'function') {
					KinkyDungeonSendTextMessage(
						3,
						`You step out of reach before ${enemyName} can fit ${restraintName}!`,
						'#88ff88',
						2
					);
				}
				// Award small escape XP for evading the attempt
				awardEscapeXP(15, false, false, restraintObj);
				delete channels[key];
				continue;
			} else if (!channel.paused) {
				// Stage 2 or 3: Restraint is already on body, pause channel (and let decay erode it)
				channel.paused = true;
				if (typeof KinkyDungeonSendTextMessage === 'function') {
					const msg = interruptReason === 'none'
						? `Distance gained! ${enemyName} cannot reach to finish securing your ${restraintName}.`
						: `${enemyName} loses focus before finishing your ${restraintName}!`;
					KinkyDungeonSendTextMessage(3, msg, '#ffff88', 2);
				}
			}
		} else if (channel.paused) {
			// Enemy is adjacent & able again; unpause if previously paused
			channel.paused = false;
			if (typeof KinkyDungeonSendTextMessage === 'function') {
				KinkyDungeonSendTextMessage(
					3,
					`${enemyName} resumes securing your ${restraintName}!`,
					'#ffaa44',
					1
				);
			}
		}

		// Decay stalled/unsuccessful attempts depending on Escape Mastery level
		applyChannelDecayIfStalled(channel, channels, enemyName, restraintObj, restraintName, !obstructed);
	}
}
