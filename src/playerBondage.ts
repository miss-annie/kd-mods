/**
 * KDAnnieMods - Player-Initiated Interruptible Multi-Stage Bondage
 *
 * Handles Pause-And-Resume 3-stage channeling for player self-bondage and player
 * tying of live dungeon targets, plus optional HUD Auto-Bondage continuation and
 * victim struggle/escape counterplay.
 */

import { AnnieConfig, getRestraintSize, logDebug } from './config';
import {
	getEnemyDisplayName as resolveEnemyDisplayName,
	getLockDisplayName,
	getRestraintDisplayNameText,
	withIndefiniteArticle
} from './displayNames';
import { getProficiencyBonus, rollD20 } from './dice';
import { getRestraintGoddessAffinity } from './goddess';
import { awardBondageXP, getAnnieSkills, getMaterialMasteryTier } from './skills';
import { BondageChannel } from './types';
import {
	calculateStageTurns,
	getEnemyBondageReadiness,
	getVulnerabilityScore,
	isEnemyWoundedOrVulnerableTieable
} from './vulnerability';
import {
	awardChannelStageXP,
	findWornItem,
	getActiveChannels,
	tagRestraintProvenance
} from './progressiveBondage';

let _suppressAutoAdvanceDepth = 0;
let _bypassSelfEquipHook = false;
let _bypassSelfLockHook = false;
let _bypassNpcCommitHook = false;

export function isNpcDirectCommitBypassActive(): boolean {
	return _bypassNpcCommitHook;
}

/**
 * Executes a callback without allowing a synchronous tick to double-advance player channels.
 */
export function withSuppressedPlayerAutoAdvance<T>(fn: () => T): T {
	_suppressAutoAdvanceDepth++;
	try {
		return fn();
	} finally {
		_suppressAutoAdvanceDepth = Math.max(0, _suppressAutoAdvanceDepth - 1);
	}
}

function getPlayerEntity(): any {
	if (typeof KDPlayer === 'function') {
		return KDPlayer() || KinkyDungeonPlayerEntity;
	}
	return typeof KinkyDungeonPlayerEntity !== 'undefined' ? KinkyDungeonPlayerEntity : null;
}

function lookupTargetEntity(targetId: number): any {
	if (targetId < 0) return null;
	if (typeof KDLookupID === 'function') {
		const found = KDLookupID(targetId);
		if (found) return found;
	}
	if (typeof KinkyDungeonEntities !== 'undefined' && Array.isArray(KinkyDungeonEntities)) {
		return KinkyDungeonEntities.find(e => e && e.id === targetId) || null;
	}
	return null;
}

function getRestraintDef(name: string): any {
	if (!name) return null;
	if (typeof KDRest === 'function') {
		const res = KDRest(name);
		if (res) return res;
	}
	if (typeof KinkyDungeonGetRestraintByName === 'function') {
		const res = KinkyDungeonGetRestraintByName(name);
		if (res) return res;
	}
	if (typeof KDRestraintsByName !== 'undefined' && KDRestraintsByName[name]) {
		return KDRestraintsByName[name];
	}
	return null;
}

export function getDisplayRestraintName(restraintName: string, def?: any): string {
	return getRestraintDisplayNameText(restraintName, def || getRestraintDef(restraintName));
}

function getEnemyDisplayName(enemy: any): string {
	return resolveEnemyDisplayName(enemy, 'target');
}

function getStageColor(stage: BondageChannel['stage']): string {
	if (stage === 'apply') return '#ffcc66';
	if (stage === 'tighten') return '#ff9944';
	if (stage === 'lock') return '#ff5555';
	return '#66ee88';
}

function emitNarrative(text: string, color = '#ffffff', priority = 3, duration = 2): void {
	if (typeof KinkyDungeonSendTextMessage === 'function') {
		KinkyDungeonSendTextMessage(priority, text, color, duration);
	}
}

function isPlayerChannel(channel: BondageChannel | null | undefined): channel is BondageChannel {
	return Boolean(channel && channel.attackerId === -1 && channel.stage !== 'completed');
}

/**
 * Returns all active or paused player-initiated bondage channels.
 */
export function getPlayerChannels(): BondageChannel[] {
	const channels = getActiveChannels();
	const list: BondageChannel[] = [];
	for (const key of Object.keys(channels)) {
		const ch = channels[key];
		if (isPlayerChannel(ch)) {
			list.push(ch);
		}
	}
	return list;
}

/**
 * Returns the primary player-initiated channel for UI controls.
 */
export function getPrimaryPlayerChannel(): BondageChannel | null {
	const list = getPlayerChannels();
	if (list.length === 0) return null;

	const selectedId = typeof KDGameData !== 'undefined' ? KDGameData?.AnnieSelectedChannelId : undefined;
	if (selectedId) {
		const exact = list.find(c => c.channelId === selectedId);
		if (exact) return exact;
	}

	const active = list.find(c => !c.paused);
	return active || list[0];
}

/**
 * Cycles the selected active/paused player channel when multiple are in progress.
 */
export function cycleSelectedPlayerChannel(delta: number): BondageChannel | null {
	const list = getPlayerChannels();
	if (list.length === 0 || typeof KDGameData === 'undefined') return null;

	const current = getPrimaryPlayerChannel();
	const idx = current ? Math.max(0, list.findIndex(c => c.channelId === current.channelId)) : 0;
	const nextIdx = (idx + delta + list.length) % list.length;
	KDGameData.AnnieSelectedChannelId = list[nextIdx].channelId;
	return list[nextIdx];
}

/**
 * Returns whether Auto-Bondage mode is currently enabled on the main HUD toggle.
 */
export function isAutoBondageEnabled(): boolean {
	if (typeof KDGameData !== 'undefined' && typeof KDGameData.AnnieAutoBondage === 'boolean') {
		return KDGameData.AnnieAutoBondage;
	}
	return AnnieConfig.bondage.autoBondageDefault;
}

/**
 * Enables or disables Auto-Bondage mode, syncing KD's delayed-action loop cleanly.
 */
export function setAutoBondageEnabled(enabled: boolean): boolean {
	if (typeof KDGameData !== 'undefined') {
		KDGameData.AnnieAutoBondage = Boolean(enabled);
	}
	if (!enabled) {
		// Pause any unpaused auto-advancing player channels so progress is never silently burned
		for (const ch of getPlayerChannels()) {
			if (!ch.paused) {
				ch.paused = true;
			}
		}
		clearAutoBondageDelayedAction();
	} else {
		syncAutoBondageDelayedAction();
	}
	logDebug(`Auto-Bondage set to ${Boolean(enabled)}`);
	return Boolean(enabled);
}

/**
 * Toggles Auto-Bondage mode from the HUD quick button.
 */
export function toggleAutoBondage(): boolean {
	const next = setAutoBondageEnabled(!isAutoBondageEnabled());
	if (next) {
		emitNarrative('You focus on automatic bondage sequencing until complete or interrupted.', '#88ffaa', 3, 2);
	} else {
		emitNarrative('Auto-bondage disabled. You decide each bondage turn yourself.', '#ffff88', 3, 2);
	}
	return next;
}

function clearAutoBondageDelayedAction(): void {
	if (typeof KDGameData !== 'undefined' && Array.isArray(KDGameData.DelayedActions)) {
		KDGameData.DelayedActions = KDGameData.DelayedActions.filter(
			(a: any) => !a?.tags?.includes('AnnieBondage')
		);
		if (KDGameData.DelayedActions.length === 0 && typeof KDAutoWaitDelayed !== 'undefined') {
			KDAutoWaitDelayed = false;
		}
	} else if (typeof KDAutoWaitDelayed !== 'undefined') {
		KDAutoWaitDelayed = false;
	}
}

/**
 * Keeps KD's native KDAutoWaitDelayed / DelayedActions queue synchronized with Auto-Bondage state.
 */
export function syncAutoBondageDelayedAction(): void {
	if (typeof KDDelayedActionUpdate !== 'undefined' && !KDDelayedActionUpdate['AnnieBondage']) {
		KDDelayedActionUpdate['AnnieBondage'] = () => {};
	}

	clearAutoBondageDelayedAction();

	const active = getPlayerChannels().find(c => !c.paused);
	if (!active || !isAutoBondageEnabled()) {
		return;
	}

	if (typeof KDGameData !== 'undefined') {
		if (!Array.isArray(KDGameData.DelayedActions)) {
			KDGameData.DelayedActions = [];
		}
		const remaining = Math.max(1, active.stageMaxProgress - active.stageProgress);
		KDGameData.DelayedActions.push({
			data: { channelId: active.channelId },
			update: 'AnnieBondage',
			time: remaining,
			tick: active.stageProgress,
			maxtime: active.stageMaxProgress,
			tags: ['Action', 'Hit', 'AnnieBondage']
		});
	}
	if (typeof KDAutoWaitDelayed !== 'undefined') {
		KDAutoWaitDelayed = true;
	}
}

function resolveChannelById(channelId?: string): BondageChannel | null {
	if (channelId) {
		const ch = getActiveChannels()[channelId];
		return isPlayerChannel(ch) ? ch : null;
	}
	return getPrimaryPlayerChannel();
}

/**
 * Pauses an active player bondage channel without discarding stage progress.
 */
export function pausePlayerChannel(channelId?: string, silent = false): boolean {
	const channel = resolveChannelById(channelId);
	if (!channel) return false;

	const wasPaused = channel.paused;
	channel.paused = true;
	clearAutoBondageDelayedAction();

	if (!silent && !wasPaused) {
		const name = getDisplayRestraintName(channel.restraintName);
		emitNarrative(`You pause securing ${name}, freeing your hands for another move.`, '#88ccff', 3, 2);
	}
	logDebug(`Paused player channel [${channel.channelId}] at stage=${channel.stage} (${channel.stageProgress}/${channel.stageMaxProgress})`);
	return true;
}

/**
 * Interrupts Auto-Bondage whenever Annie picks another turn action (move, attack, spell, struggle)
 * or takes combat damage, cleanly preserving stage progress in paused state.
 */
export function interruptAutoBondageForTurnDecision(reason = 'turn_decision'): void {
	const unpaused = getPlayerChannels().filter(c => !c.paused);
	if (unpaused.length > 0) {
		for (const ch of unpaused) {
			ch.paused = true;
			logDebug(`Interrupted channel [${ch.channelId}] due to ${reason} at stage=${ch.stage} (${ch.stageProgress}/${ch.stageMaxProgress})`);
		}
		emitNarrative('You pause your bondage work to react.', '#ffff88', 2, 1);
	}
	clearAutoBondageDelayedAction();
}

/**
 * Completely stops/cancels a player bondage channel at its exact current stage:
 * - Stage 1 (apply): aborts cleanly; restraint was never attached.
 * - Stage 2 (tighten): leaves the restraint fitted loosely & unlocked.
 * - Stage 3 (lock): leaves the tightened restraint unlocked.
 */
export function stopPlayerChannel(channelId?: string, reason = 'player_stop'): boolean {
	const channel = resolveChannelById(channelId);
	if (!channel) return false;

	const channels = getActiveChannels();
	const name = getDisplayRestraintName(channel.restraintName);
	const stage = channel.stage;

	delete channels[channel.channelId];
	if (typeof KDGameData !== 'undefined' && KDGameData.AnnieSelectedChannelId === channel.channelId) {
		delete KDGameData.AnnieSelectedChannelId;
	}
	syncAutoBondageDelayedAction();

	if (reason === 'player_stop') {
		if (stage === 'apply') {
			emitNarrative(`You stop before fastening ${name}.`, '#aaccff', 3, 2);
		} else if (stage === 'tighten') {
			emitNarrative(`You stop cinching ${name}, leaving it loosely fitted and unlocked.`, '#aaccff', 3, 2);
		} else if (stage === 'lock') {
			emitNarrative(`You leave ${name} unlocked and turn your attention elsewhere.`, '#aaccff', 3, 2);
		}
	}
	logDebug(`Stopped player channel [${channel.channelId}] reason=${reason} stage=${stage} (${channel.stageProgress}/${channel.stageMaxProgress})`);
	return true;
}

/**
 * Cleans up any active/paused self-bondage channel if Annie removes/struggles out of the item.
 */
export function onPlayerRestraintRemoved(restraint: any): void {
	if (!restraint) return;
	const targetName = typeof KDRestraint === 'function' ? (KDRestraint(restraint)?.name || restraint.name) : restraint.name;
	if (!targetName) return;

	const channels = getActiveChannels();
	for (const key of Object.keys(channels)) {
		const ch = channels[key];
		if (ch && ch.attackerId === -1 && ch.isSelfBondage && ch.restraintName === targetName) {
			delete channels[key];
			logDebug(`Cleared self-bondage channel [${ch.channelId}] because target freed herself.`);
		}
	}
	syncAutoBondageDelayedAction();
}

function consumeLooseItemFromInventory(itemName: string, quantity = 1): void {
	if (!itemName) return;
	if (typeof KinkyDungeonInventoryGetLoose === 'function') {
		const loose = KinkyDungeonInventoryGetLoose(itemName);
		if (loose) {
			if ((loose.quantity || 1) > quantity) {
				loose.quantity -= quantity;
			} else if (typeof KinkyDungeonInventoryRemove === 'function') {
				KinkyDungeonInventoryRemove(loose);
			} else if (typeof KinkyDungeonInventoryRemoveSafe === 'function') {
				KinkyDungeonInventoryRemoveSafe(loose);
			}
			return;
		}
	}
	const anyGlobal = globalThis as any;
	if (typeof anyGlobal.KinkyDungeonInventoryGetSafe === 'function') {
		const item = anyGlobal.KinkyDungeonInventoryGetSafe(itemName);
		if (item) {
			if ((item.quantity || 1) > quantity) {
				item.quantity -= quantity;
			} else if (typeof KinkyDungeonInventoryRemoveSafe === 'function') {
				KinkyDungeonInventoryRemoveSafe(item);
			}
		}
	}
}

function buildNpcRestraintsAccessCheck(enemy: any, channel: BondageChannel): boolean {
	if (!channel.npcSlot) {
		return (enemy.boundLevel || 0) > 0;
	}
	if (typeof KDGetNPCRestraints === 'function') {
		const rests = KDGetNPCRestraints(enemy.id);
		if (!rests) return false;
		const slotItem = rests[channel.npcSlot];
		if (!slotItem) return false;
		if (channel.appliedRestraintId && slotItem.id !== channel.appliedRestraintId) return false;
		return slotItem.name === channel.restraintName;
	}
	return true;
}

function removePartialNpcRestraintOnEscape(enemy: any, channel: BondageChannel): void {
	if (!enemy) return;
	if (channel.npcSlot && typeof KDSetNPCRestraint === 'function') {
		KDSetNPCRestraint(enemy.id, channel.npcSlot, undefined);
	}
	if (enemy.boundLevel && enemy.boundLevel > 0) {
		enemy.boundLevel = Math.max(0, enemy.boundLevel - Math.max(2, (getRestraintDef(channel.restraintName)?.power || 3) * 0.5));
	}
}

function isNpcSubduedOrWilling(enemy: any, player: any): boolean {
	if (!enemy) return false;
	if (typeof KDHelpless === 'function' && KDHelpless(enemy)) return true;
	if (typeof KinkyDungeonIsDisabled === 'function' && KinkyDungeonIsDisabled(enemy)) return true;
	if (enemy.stun > 0 || enemy.freeze > 0 || enemy.sleep > 0 || enemy.hp <= 0.52) return true;
	if (typeof KDWillingBondage === 'function' && KDWillingBondage(enemy, player)) return true;
	if (enemy.playWithPlayer && typeof (globalThis as any).KDCanDom === 'function' && (globalThis as any).KDCanDom(enemy)) return true;
	return false;
}

/**
 * Evaluates whether a bound/partially bound NPC victim breaks free or wakes up resisting.
 */
function checkNpcVictimResistance(channel: BondageChannel, enemy: any, player: any): { broken: boolean; struggled: boolean } {
	// 1. Did vanilla NPC struggle already remove the fitted restraint?
	if (channel.stage !== 'apply' && !buildNpcRestraintsAccessCheck(enemy, channel)) {
		return { broken: true, struggled: true };
	}

	// 2. If victim is subdued/helpless/willing, they cannot break loose right now
	if (isNpcSubduedOrWilling(enemy, player)) {
		return { broken: false, struggled: false };
	}

	// 3. Victim is awake and conscious: if already finished locking & strapped, don't override vanilla
	if (channel.stage === 'lock') {
		const wornSlot = channel.npcSlot && typeof KDGetNPCRestraints === 'function'
			? KDGetNPCRestraints(enemy.id)?.[channel.npcSlot]
			: null;
		if (wornSlot?.lock) {
			return { broken: false, struggled: false };
		}
	}

	const def = getRestraintDef(channel.restraintName);
	const skills = getAnnieSkills();
	const affinity = getRestraintGoddessAffinity(def || channel.restraintName);
	const masteryBonus = getMaterialMasteryTier(def);
	const bindStunBonus = (enemy.bindStun || 0) > 0 ? 3 : 0;
	const binderDC = AnnieConfig.bondage.victimEscapeBaseDC
		+ getProficiencyBonus(skills.bondageLevel)
		+ affinity.dndMod
		+ masteryBonus
		+ bindStunBonus
		+ (channel.stage === 'apply' ? -3 : channel.stage === 'tighten' ? -AnnieConfig.bondage.victimLooseStage2EscapeBonus : 0);

	const enemyBonus = Math.floor((enemy.Enemy?.power || 1) / 2);
	const escapeRoll = rollD20() + enemyBonus;
	logDebug(`Victim escape check on [${channel.channelId}] stage=${channel.stage}: roll ${escapeRoll} vs DC ${binderDC}`);

	if (escapeRoll >= binderDC) {
		if (channel.stage !== 'apply') {
			removePartialNpcRestraintOnEscape(enemy, channel);
		}
		return { broken: true, struggled: true };
	}

	// Victim resisted/woke up even if they didn't shake off the straps this exact tick
	return { broken: false, struggled: true };
}

function transitionToNextPlayerStage(channel: BondageChannel, target: any, def: any, nextStage: 'tighten' | 'lock'): void {
	const skills = getAnnieSkills();
	const targetVuln = channel.isSelfBondage ? 0 : getVulnerabilityScore(target);
	const size = getRestraintSize(def);

	channel.stage = nextStage;
	channel.stageProgress = 0;
	channel.stageMaxProgress = calculateStageTurns(
		nextStage,
		size,
		targetVuln,
		skills.bondageLevel,
		def,
		true,
		channel.isSelfBondage
	);
}

function commitSelfChannelStage(channel: BondageChannel, def: any): void {
	const channels = getActiveChannels();
	const restraintName = getDisplayRestraintName(channel.restraintName, def);
	const pd = channel.pendingData || {};
	const data = pd.data || {};

	if (channel.stage === 'apply') {
		const deepFlag = typeof KinkyDungeonStatsChoice !== 'undefined' && typeof KinkyDungeonStatsChoice.has === 'function'
			&& KinkyDungeonStatsChoice.has('MagicHands') ? true : undefined;
		let added: any = true;
		if (typeof KinkyDungeonAddRestraintIfWeaker === 'function' && def) {
			const group = def.Group || data.Group || data.group;
			const currentItem = typeof KinkyDungeonGetRestraintItem === 'function' && group
				? KinkyDungeonGetRestraintItem(group)
				: null;
			const keepFlag = Boolean(currentItem && data.currentItem);
			added = KinkyDungeonAddRestraintIfWeaker(
				def,
				0,
				true,
				'',
				keepFlag,
				false,
				data.events,
				data.faction || channel.faction,
				typeof KDDebugLink !== 'undefined' ? KDDebugLink : deepFlag,
				data.curse,
				undefined,
				undefined,
				data.inventoryVariant,
				undefined,
				undefined,
				undefined,
				undefined,
				true
			);
		}

		if (added === 0 || added === false) {
			delete channels[channel.channelId];
			syncAutoBondageDelayedAction();
			const cantMsg = typeof TextGet === 'function' && HasText?.('KDCantEquip')
				? TextGet('KDCantEquip').replace('RestraintName', restraintName)
				: `Could not fit ${restraintName}.`;
			emitNarrative(cantMsg, 'yellow', 4, 2);
			return;
		}

		const itemToConsume = pd.kind === 'equipGeneric' ? (data.item?.name || data.name) : data.name;
		consumeLooseItemFromInventory(itemToConsume, data.quantity || 1);
		tagRestraintProvenance(channel.restraintName, 'self', true);
		awardChannelStageXP(channel, 25, def);

		if (typeof KDSoundEnabled === 'function' && KDSoundEnabled() && typeof KinkyDungeonPlaySound_SingleFrame === 'function') {
			KinkyDungeonPlaySound_SingleFrame(KinkyDungeonRootDirectory + 'Audio/Unlock.ogg');
		}

		emitNarrative(`You slip ${restraintName} loosely into position against your skin.`, '#ffcc66', 4, 2);
		transitionToNextPlayerStage(channel, getPlayerEntity(), def, 'tighten');
		logDebug(`Self-bondage [${channel.channelId}] apply -> tighten (${channel.stageMaxProgress} turns)`);
		return;
	}

	if (channel.stage === 'tighten') {
		const worn = findWornItem(channel.restraintName);
		if (!worn) {
			delete channels[channel.channelId];
			syncAutoBondageDelayedAction();
			return;
		}
		worn.tightness = 3;
		if (!worn.annieData) {
			tagRestraintProvenance(channel.restraintName, 'self', true);
		} else {
			worn.annieData.tightenedBy = 'self';
		}
		awardChannelStageXP(channel, 45, def);

		const isLockable = typeof KinkyDungeonIsLockable !== 'function' || !def || KinkyDungeonIsLockable(def);
		if (channel.lockType && isLockable) {
			emitNarrative(`You pull ${restraintName} snugly tight, ready for the lock.`, '#ff9944', 4, 2);
			transitionToNextPlayerStage(channel, getPlayerEntity(), def, 'lock');
			logDebug(`Self-bondage [${channel.channelId}] tighten -> lock (${channel.stageMaxProgress} turns)`);
		} else {
			emitNarrative(`You cinch ${restraintName} taut and secure against your limbs.`, '#66ee88', 5, 2);
			delete channels[channel.channelId];
			if (typeof KDGameData !== 'undefined' && KDGameData.AnnieSelectedChannelId === channel.channelId) {
				delete KDGameData.AnnieSelectedChannelId;
			}
			logDebug(`Self-bondage [${channel.channelId}] completed (tightened, unlocked).`);
		}
		return;
	}

	if (channel.stage === 'lock') {
		let worn = findWornItem(channel.restraintName);
		if (!worn && pd.data?.group && typeof KinkyDungeonGetRestraintItem === 'function') {
			let root = KinkyDungeonGetRestraintItem(pd.data.group);
			if (pd.data.index && typeof KDDynamicLinkList === 'function' && root) {
				worn = KDDynamicLinkList(root, true)[pd.data.index] || root;
			} else {
				worn = root;
			}
		}
		if (!worn) {
			delete channels[channel.channelId];
			syncAutoBondageDelayedAction();
			return;
		}

		if (typeof KinkyDungeonLock === 'function') {
			_bypassSelfLockHook = true;
			try {
				KinkyDungeonLock(worn, channel.lockType);
			} finally {
				_bypassSelfLockHook = false;
			}
		} else {
			worn.lock = channel.lockType;
		}

		if (worn.annieData) {
			worn.annieData.lockedBy = 'self';
		}
		awardChannelStageXP(channel, 60, def);
		emitNarrative(`*CLICK!* You seal ${withIndefiniteArticle(getLockDisplayName(channel.lockType))} onto your ${restraintName}.`, '#ff6666', 5, 3);
		delete channels[channel.channelId];
		if (typeof KDGameData !== 'undefined' && KDGameData.AnnieSelectedChannelId === channel.channelId) {
			delete KDGameData.AnnieSelectedChannelId;
		}
		logDebug(`Self-bondage [${channel.channelId}] locked with ${channel.lockType}.`);
	}
}

function stampNpcSlotMetadata(enemyId: number, slot: string | undefined, patch: Record<string, any>): void {
	if (!slot || typeof KDGetNPCRestraints !== 'function') return;
	const rests = KDGetNPCRestraints(enemyId);
	const slotItem = rests?.[slot];
	if (!slotItem) return;
	Object.assign(slotItem, patch);
	if (typeof KDSetNPCRestraint === 'function') {
		KDSetNPCRestraint(enemyId, slot, slotItem);
	}
}

function commitNpcChannelStage(channel: BondageChannel, enemy: any, def: any, origSetNPCRestraint: any): void {
	const channels = getActiveChannels();
	const restraintName = getDisplayRestraintName(channel.restraintName, def);
	const enemyName = getEnemyDisplayName(enemy);
	const pd = channel.pendingData || {};
	const skills = getAnnieSkills();
	const bondagePB = getProficiencyBonus(skills.bondageLevel);

	if (channel.stage === 'apply') {
		if (pd.kind === 'invBondage') {
			const power = def?.power || 3;
			const bondageType = typeof KDRestraintBondageType === 'function' ? KDRestraintBondageType({ name: channel.restraintName, ...def }) : 'Rope';
			const mult = typeof KDRestraintBondageMult === 'function' ? KDRestraintBondageMult({ name: channel.restraintName, ...def }, enemy) : 1;
			if (typeof KDTieUpEnemy === 'function') {
				KDTieUpEnemy(enemy, Math.max(1, Math.round(power * mult * 0.45)), bondageType);
			}
			consumeLooseItemFromInventory(pd.itemName || channel.restraintName, 1);
			const boundItemName = pd.inventoryVariant || channel.restraintName;
			if (!enemy.items) enemy.items = [];
			enemy.items.push(boundItemName);
			if (!enemy.annieInvBondageItems) enemy.annieInvBondageItems = [];
			enemy.annieInvBondageItems.push(boundItemName);
			if (typeof KDSoundEnabled === 'function' && KDSoundEnabled() && typeof AudioPlayInstantSoundKD === 'function') {
				AudioPlayInstantSoundKD(KinkyDungeonRootDirectory + 'Audio/LockLight.ogg');
			}
			awardChannelStageXP(channel, 25, def);
			emitNarrative(`You slip ${restraintName} loosely around ${enemyName}.`, '#ffcc66', 4, 2);
			transitionToNextPlayerStage(channel, enemy, def, 'tighten');
			return;
		}

		// npcRestraint via KDInputSetNPCRestraint (always unlocked in Stage 1)
		let ok = true;
		if (typeof origSetNPCRestraint === 'function') {
			_bypassNpcCommitHook = true;
			try {
				ok = origSetNPCRestraint({ ...pd.data, lock: '' });
			} finally {
				_bypassNpcCommitHook = false;
			}
		}
		if (!ok) {
			delete channels[channel.channelId];
			syncAutoBondageDelayedAction();
			return;
		}
		if (channel.npcSlot && typeof KDGetNPCRestraints === 'function') {
			const rests = KDGetNPCRestraints(enemy.id);
			if (rests?.[channel.npcSlot]?.id) {
				channel.appliedRestraintId = rests[channel.npcSlot].id;
			}
			stampNpcSlotMetadata(enemy.id, channel.npcSlot, {
				annieTightness: 0,
				annieLoose: true,
				annieTightenedBy: 'Player'
			});
		}
		if (typeof KDSetCollFlag === 'function' && enemy.id > 0) {
			KDSetCollFlag(enemy.id, 'restrained', 1);
			KDSetCollFlag(enemy.id, 'restrained_recently', 24);
		}
		if (typeof KDNPCChar !== 'undefined' && typeof KDRefreshCharacter !== 'undefined' && KDNPCChar.get(enemy.id)) {
			KDRefreshCharacter.set(KDNPCChar.get(enemy.id), true);
		}
		if (pd.data?.quantityItem && pd.data?.quantityCount) {
			consumeLooseItemFromInventory(pd.data.quantityItem.name, pd.data.quantityCount);
		}
		awardChannelStageXP(channel, 25, def);
		emitNarrative(`You drape ${restraintName} loosely into place on ${enemyName}.`, '#ffcc66', 4, 2);
		transitionToNextPlayerStage(channel, enemy, def, 'tighten');
		return;
	}

	if (channel.stage === 'tighten') {
		if (!buildNpcRestraintsAccessCheck(enemy, channel)) {
			delete channels[channel.channelId];
			syncAutoBondageDelayedAction();
			return;
		}
		if (pd.kind === 'invBondage') {
			const power = def?.power || 3;
			const bondageType = typeof KDRestraintBondageType === 'function' ? KDRestraintBondageType({ name: channel.restraintName, ...def }) : 'Rope';
			const mult = typeof KDRestraintBondageMult === 'function' ? KDRestraintBondageMult({ name: channel.restraintName, ...def }, enemy) : 1;
			if (typeof KDTieUpEnemy === 'function') {
				KDTieUpEnemy(enemy, Math.max(1, Math.round(power * mult * 0.55)), bondageType);
			}
			const status = pd.status;
			if (status && typeof KDApplyBuffToEntity === 'function') {
				if (status.belt && typeof KDChastity !== 'undefined') KDApplyBuffToEntity(enemy, KDChastity);
				if (status.toy && typeof KDToy !== 'undefined') KDApplyBuffToEntity(enemy, KDToy);
				if (status.bind) enemy.bind = Math.max(enemy.bind || 0, status.bind);
				if (status.slow) enemy.slow = Math.max(enemy.slow || 0, status.slow);
			}
		} else {
			// Reinforce enemy boundLevel as straps cinch tight
			const bonus = Math.max(2, (def?.power || 3) * (1 + Math.max(0, bondagePB - 2) * 0.12));
			enemy.boundLevel = (enemy.boundLevel || 0) + bonus;
			stampNpcSlotMetadata(enemy.id, channel.npcSlot, {
				annieTightness: 2,
				annieLoose: false,
				annieTightenedBy: 'Player'
			});
		}
		// Tightening straps briefly staggers the captive
		const cinchStun = channel.itemSize === 'large' || channel.itemSize === 'complex' ? 2 : 1;
		enemy.bindStun = Math.max(enemy.bindStun || 0, cinchStun);
		awardChannelStageXP(channel, 45, def);

		if (channel.lockType) {
			emitNarrative(`You cinch ${restraintName} tight against ${enemyName}, preparing the lock.`, '#ff9944', 4, 2);
			transitionToNextPlayerStage(channel, enemy, def, 'lock');
		} else {
			emitNarrative(`You cinch ${restraintName} tight around ${enemyName}, holding them fast.`, '#66ee88', 5, 2);
			delete channels[channel.channelId];
			if (typeof KDGameData !== 'undefined' && KDGameData.AnnieSelectedChannelId === channel.channelId) {
				delete KDGameData.AnnieSelectedChannelId;
			}
		}
		return;
	}

	if (channel.stage === 'lock') {
		if (pd.kind === 'invBondage') {
			const power = def?.power || 3;
			const bondageType = typeof KDRestraintBondageType === 'function' ? KDRestraintBondageType({ name: channel.restraintName, ...def }) : 'Rope';
			if (typeof KDTieUpEnemy === 'function') {
				KDTieUpEnemy(enemy, Math.max(1, Math.round(power * 0.35)), bondageType);
			}
			enemy.bindStun = Math.max(enemy.bindStun || 0, 2);
		} else {
			stampNpcSlotMetadata(enemy.id, channel.npcSlot, {
				lock: channel.lockType,
				annieTightness: 3,
				annieLoose: false,
				annieLockedBy: 'Player'
			});
		}
		if (typeof KDNPCChar !== 'undefined' && typeof KDRefreshCharacter !== 'undefined' && KDNPCChar.get(enemy.id)) {
			KDRefreshCharacter.set(KDNPCChar.get(enemy.id), true);
		}
		awardChannelStageXP(channel, 60, def);
		emitNarrative(`*CLICK!* You snap ${withIndefiniteArticle(getLockDisplayName(channel.lockType))} shut on ${enemyName}'s ${restraintName}.`, '#ff6666', 5, 3);
		delete channels[channel.channelId];
		if (typeof KDGameData !== 'undefined' && KDGameData.AnnieSelectedChannelId === channel.channelId) {
			delete KDGameData.AnnieSelectedChannelId;
		}
	}
}

let _origKDInputSetNPCRestraint: any = null;

function advanceSinglePlayerChannel(channel: BondageChannel): boolean {
	const channels = getActiveChannels();
	const def = getRestraintDef(channel.restraintName);
	const restraintName = getDisplayRestraintName(channel.restraintName, def);
	const player = getPlayerEntity();

	let target: any = player;
	if (!channel.isSelfBondage) {
		target = lookupTargetEntity(channel.targetId);
		if (!target || target.hp <= 0) {
			delete channels[channel.channelId];
			syncAutoBondageDelayedAction();
			return false;
		}
		const dist = player ? Math.max(Math.abs(target.x - player.x), Math.abs(target.y - player.y)) : 0;
		if (dist > 1.5) {
			channel.paused = true;
			clearAutoBondageDelayedAction();
			emitNarrative(`Step adjacent to ${getEnemyDisplayName(target)} to keep fastening ${restraintName}.`, '#ffff88', 3, 2);
			return false;
		}

		// Victim check before advancing
		const res = checkNpcVictimResistance(channel, target, player);
		if (res.broken) {
			delete channels[channel.channelId];
			syncAutoBondageDelayedAction();
			emitNarrative(`${getEnemyDisplayName(target)} twists free and sheds the ${restraintName}!`, '#ff6666', 4, 2);
			return false;
		}
		if (res.struggled && isAutoBondageEnabled()) {
			channel.paused = true;
			clearAutoBondageDelayedAction();
			emitNarrative(`${getEnemyDisplayName(target)} fights to break free of ${restraintName}!`, '#ffaa44', 4, 2);
			return false;
		}
	} else {
		// Verify worn self restraint still exists on Stage 2/3
		if (channel.stage !== 'apply' && !findWornItem(channel.restraintName)) {
			delete channels[channel.channelId];
			syncAutoBondageDelayedAction();
			return false;
		}
	}

	channel.stageProgress += 1;
	logDebug(`Player channel [${channel.channelId}] stage=${channel.stage} (${channel.stageProgress}/${channel.stageMaxProgress})`);

	if (channel.stageProgress >= channel.stageMaxProgress) {
		if (channel.isSelfBondage) {
			commitSelfChannelStage(channel, def);
		} else {
			commitNpcChannelStage(channel, target, def, _origKDInputSetNPCRestraint);
		}
	} else {
		const color = getStageColor(channel.stage);
		if (channel.stage === 'apply') {
			emitNarrative(`You continue fitting ${restraintName}...`, color, 2, 1);
		} else if (channel.stage === 'tighten') {
			emitNarrative(`You draw ${restraintName} a notch tighter...`, color, 2, 1);
		} else {
			emitNarrative(`You align the lock clasp on ${restraintName}...`, color, 2, 1);
		}
	}

	syncAutoBondageDelayedAction();
	return true;
}

/**
 * Advances one turn of a player-initiated bondage channel (used by Continue / Resume UI buttons).
 */
export function advancePlayerChannelStep(channelId?: string, consumeWorldTurn = true): boolean {
	const channel = resolveChannelById(channelId);
	if (!channel) return false;

	const player = getPlayerEntity();
	if (!channel.isSelfBondage && channel.targetId >= 0) {
		const target = lookupTargetEntity(channel.targetId);
		if (!target || target.hp <= 0) {
			stopPlayerChannel(channel.channelId, 'target_gone');
			return false;
		}
		const dist = player ? Math.max(Math.abs(target.x - player.x), Math.abs(target.y - player.y)) : 0;
		if (dist > 1.5) {
			emitNarrative(`Move closer to ${getEnemyDisplayName(target)} before resuming ${getDisplayRestraintName(channel.restraintName)}.`, '#ffff88', 3, 2);
			return false;
		}
	}

	channel.paused = false;
	const ok = advanceSinglePlayerChannel(channel);
	if (ok && consumeWorldTurn && typeof KinkyDungeonAdvanceTime === 'function') {
		withSuppressedPlayerAutoAdvance(() => {
			KinkyDungeonAdvanceTime(1, true);
		});
	}
	return ok;
}

/**
 * Resumes a paused channel (and either enables auto-continuation or advances 1 turn immediately).
 */
export function resumePlayerChannel(channelId?: string, stepNow = true): boolean {
	const channel = resolveChannelById(channelId);
	if (!channel) return false;

	channel.paused = false;
	if (stepNow) {
		return advancePlayerChannelStep(channel.channelId, true);
	}
	syncAutoBondageDelayedAction();
	return true;
}

/**
 * Validates all player-initiated channels during every turn tick (victim escapes, proximity pause, removal).
 */
export function processPlayerBondageTick(): void {
	const player = getPlayerEntity();
	if (!player) return;

	const channels = getActiveChannels();
	let changed = false;

	for (const key of Object.keys(channels)) {
		const ch = channels[key];
		if (!ch || ch.attackerId !== -1) continue;

		if (ch.isSelfBondage) {
			if ((ch.stage === 'tighten' || ch.stage === 'lock') && !findWornItem(ch.restraintName)) {
				delete channels[key];
				changed = true;
				logDebug(`Cleared self-bondage channel [${ch.channelId}] — item no longer worn.`);
			}
			continue;
		}

		const enemy = lookupTargetEntity(ch.targetId);
		if (!enemy || enemy.hp <= 0) {
			delete channels[key];
			changed = true;
			continue;
		}

		const dist = Math.max(Math.abs(enemy.x - player.x), Math.abs(enemy.y - player.y));
		if (dist > 1.5 && !ch.paused) {
			ch.paused = true;
			changed = true;
			emitNarrative(`You step back from ${getEnemyDisplayName(enemy)}, pausing ${getDisplayRestraintName(ch.restraintName)}.`, '#ffff88', 3, 2);
		}

		// When paused (or victim wakes up), victim can try to get rid of partial/loose bondage
		if (ch.paused) {
			const res = checkNpcVictimResistance(ch, enemy, player);
			if (res.broken) {
				const name = getDisplayRestraintName(ch.restraintName);
				delete channels[key];
				changed = true;
				emitNarrative(`${getEnemyDisplayName(enemy)} breaks free and sheds the ${name}!`, '#ff6666', 4, 2);
			}
		}
	}

	if (changed) {
		syncAutoBondageDelayedAction();
	}
}

/**
 * Advances active unpaused player channels when Auto-Bondage is enabled and running.
 */
export function advanceActivePlayerChannelsOnTick(): void {
	if (_suppressAutoAdvanceDepth > 0 || !isAutoBondageEnabled()) return;

	const channels = getPlayerChannels();
	for (const ch of channels) {
		if (!ch.paused && ch.stage !== 'completed') {
			advanceSinglePlayerChannel(ch);
		}
	}
	syncAutoBondageDelayedAction();
}

function initiatePlayerSelfEquipChannel(data: any, kind: 'equip' | 'equipGeneric'): boolean {
	const name = data?.name;
	const newItem = getRestraintDef(name);
	if (!newItem) return false;

	const channels = getActiveChannels();
	const channelKey = `-1_${newItem.name}`;
	if (typeof KDGameData !== 'undefined') {
		KDGameData.AnnieSelectedChannelId = channelKey;
	}

	const existing = channels[channelKey];
	if (existing && isPlayerChannel(existing)) {
		return resumePlayerChannel(channelKey, true);
	}

	const player = getPlayerEntity();
	const skills = getAnnieSkills();
	const size = getRestraintSize(newItem);
	const turns = calculateStageTurns('apply', size, 0, skills.bondageLevel, newItem, true, true);

	if (typeof (globalThis as any).KinkyDungeonSetFlag === 'function') {
		(globalThis as any).KinkyDungeonSetFlag('SelfBondage', 1);
	}

	const channel: BondageChannel = {
		channelId: channelKey,
		attackerId: -1,
		targetId: -1,
		restraintName: newItem.name,
		stage: 'apply',
		stageProgress: 1,
		stageMaxProgress: turns,
		isSelfBondage: true,
		lockType: data.lock || '',
		faction: data.faction,
		source: 'self',
		paused: false,
		itemSize: size,
		pendingData: { kind, data: { ...data } }
	};
	channels[channelKey] = channel;

	const dispName = getDisplayRestraintName(newItem.name, newItem);
	if (channel.stageProgress >= channel.stageMaxProgress) {
		commitSelfChannelStage(channel, newItem);
	} else {
		emitNarrative(`You begin fitting ${dispName} onto yourself...`, '#ffcc66', 4, 2);
	}

	syncAutoBondageDelayedAction();
	if (typeof KinkyDungeonAdvanceTime === 'function') {
		withSuppressedPlayerAutoAdvance(() => KinkyDungeonAdvanceTime(1, true));
	}
	return true;
}

function initiatePlayerLockChannel(data: any): boolean {
	if (!data || !data.group || !data.type) return false;
	if (typeof KinkyDungeonGetRestraintItem !== 'function') return false;

	let item = KinkyDungeonGetRestraintItem(data.group);
	if (data.index && typeof KDDynamicLinkList === 'function' && item) {
		const list = KDDynamicLinkList(item, true);
		if (list[data.index]) item = list[data.index];
	}
	if (!item || item.lock) return false;

	const def = typeof KDRestraint === 'function' ? (KDRestraint(item) || item) : item;
	if (typeof KinkyDungeonIsLockable === 'function' && def && !KinkyDungeonIsLockable(def)) {
		return false;
	}

	const channels = getActiveChannels();
	const channelKey = `-1_${def.name || item.name}`;
	if (typeof KDGameData !== 'undefined') {
		KDGameData.AnnieSelectedChannelId = channelKey;
	}

	const existing = channels[channelKey];
	if (existing && isPlayerChannel(existing)) {
		existing.lockType = data.type;
		return resumePlayerChannel(channelKey, true);
	}

	const skills = getAnnieSkills();
	const size = getRestraintSize(def);
	const turns = calculateStageTurns('lock', size, 0, skills.bondageLevel, def, true, true);
	const channel: BondageChannel = {
		channelId: channelKey,
		attackerId: -1,
		targetId: -1,
		restraintName: def.name || item.name,
		stage: 'lock',
		stageProgress: 1,
		stageMaxProgress: turns,
		isSelfBondage: true,
		lockType: data.type,
		source: 'self',
		paused: false,
		itemSize: size,
		pendingData: { kind: 'lock', data: { ...data } }
	};
	channels[channelKey] = channel;

	const dispName = getDisplayRestraintName(channel.restraintName, def);
	if (channel.stageProgress >= channel.stageMaxProgress) {
		commitSelfChannelStage(channel, def);
	} else {
		emitNarrative(`You position ${withIndefiniteArticle(getLockDisplayName(data.type))} against ${dispName}...`, '#ff6666', 4, 2);
	}

	syncAutoBondageDelayedAction();
	if (typeof KinkyDungeonAdvanceTime === 'function') {
		withSuppressedPlayerAutoAdvance(() => KinkyDungeonAdvanceTime(1, true));
	}
	return true;
}

function initiatePlayerNpcRestraintChannel(data: any): boolean {
	const enemy = lookupTargetEntity(data.npc);
	if (!enemy || !data.restraint) return false;

	const player = getPlayerEntity();
	const def = getRestraintDef(data.restraint);
	if (!def) return false;

	const willing = Boolean(data.force) || (typeof KDWillingBondage === 'function' && KDWillingBondage(enemy, player));
	if (typeof KDCanEquipItemOnNPC === 'function') {
		const condition = KDCanEquipItemOnNPC(def, data.npc, willing, data.lock || def.DefaultLock, data.curse || def.curse);
		if (condition) {
			if (typeof KinkyDungeonSendTextMessage === 'function' && typeof TextGet === 'function') {
				KinkyDungeonSendTextMessage(8, TextGet('KDBondageCondition_' + condition), '#ff5555', 1, true);
			}
			return false;
		}
	}

	const channels = getActiveChannels();
	const channelKey = `-1_npc_${enemy.id}_${def.name}`;
	if (typeof KDGameData !== 'undefined') {
		KDGameData.AnnieSelectedChannelId = channelKey;
	}

	const existing = channels[channelKey];
	if (existing && isPlayerChannel(existing)) {
		return resumePlayerChannel(channelKey, true);
	}

	const targetVuln = getVulnerabilityScore(enemy);
	const skills = getAnnieSkills();
	const size = getRestraintSize(def);
	const turns = calculateStageTurns('apply', size, targetVuln, skills.bondageLevel, def, true, false);

	const channel: BondageChannel = {
		channelId: channelKey,
		attackerId: -1,
		targetId: enemy.id,
		restraintName: def.name,
		stage: 'apply',
		stageProgress: 1,
		stageMaxProgress: turns,
		isSelfBondage: false,
		lockType: data.lock || '',
		faction: data.faction,
		source: 'npc',
		paused: false,
		itemSize: size,
		npcSlot: data.slot,
		pendingData: { kind: 'npcRestraint', data: { ...data } }
	};
	channels[channelKey] = channel;

	const dispName = getDisplayRestraintName(def.name, def);
	if (channel.stageProgress >= channel.stageMaxProgress) {
		commitNpcChannelStage(channel, enemy, def, _origKDInputSetNPCRestraint);
	} else {
		emitNarrative(`You begin securing ${dispName} onto ${getEnemyDisplayName(enemy)}...`, '#ffcc66', 4, 2);
	}

	if (typeof KinkyDungeonDrawState !== 'undefined' && KinkyDungeonDrawState === 'Bondage' && typeof KDGoToScreen === 'function') {
		KDGoToScreen('Game');
	}

	syncAutoBondageDelayedAction();
	if (typeof KinkyDungeonAdvanceTime === 'function') {
		withSuppressedPlayerAutoAdvance(() => KinkyDungeonAdvanceTime(1, true));
	}
	return true;
}

function initiatePlayerInvBondageChannel(enemy: any, item: any): boolean {
	const def = typeof KDRestraint === 'function' ? (KDRestraint(item) || item) : item;
	if (!enemy || !def) return false;

	const channels = getActiveChannels();
	const channelKey = `-1_npc_${enemy.id}_${def.name}`;
	if (typeof KDGameData !== 'undefined') {
		KDGameData.AnnieSelectedChannelId = channelKey;
	}

	const existing = channels[channelKey];
	if (existing && isPlayerChannel(existing)) {
		return resumePlayerChannel(channelKey, true);
	}

	const skills = getAnnieSkills();
	const targetVuln = getVulnerabilityScore(enemy);
	const size = getRestraintSize(def);
	const turns = calculateStageTurns('apply', size, targetVuln, skills.bondageLevel, def, true, false);
	const status = typeof KDRestraintBondageStatus === 'function' ? KDRestraintBondageStatus(item) : undefined;
	const resolvedLock = item?.lock || def?.DefaultLock || def?.defaultLock || '';

	const channel: BondageChannel = {
		channelId: channelKey,
		attackerId: -1,
		targetId: enemy.id,
		restraintName: def.name,
		stage: 'apply',
		stageProgress: 1,
		stageMaxProgress: turns,
		isSelfBondage: false,
		lockType: resolvedLock,
		faction: item.faction,
		source: 'npc',
		paused: false,
		itemSize: size,
		pendingData: {
			kind: 'invBondage',
			itemName: item.name,
			inventoryVariant: item.inventoryVariant,
			status
		}
	};
	channels[channelKey] = channel;

	const dispName = getDisplayRestraintName(def.name, def);
	if (channel.stageProgress >= channel.stageMaxProgress) {
		commitNpcChannelStage(channel, enemy, def, _origKDInputSetNPCRestraint);
	} else {
		emitNarrative(`You draw out ${dispName} to restrain ${getEnemyDisplayName(enemy)}...`, '#ffcc66', 4, 2);
	}

	syncAutoBondageDelayedAction();
	if (typeof KinkyDungeonAdvanceTime === 'function') {
		withSuppressedPlayerAutoAdvance(() => KinkyDungeonAdvanceTime(1, true));
	}
	return true;
}

function isEquipBlockedOrAlreadyWorn(data: any): boolean {
	const newItem = getRestraintDef(data?.name);
	if (!newItem || typeof KinkyDungeonGetRestraintItem !== 'function') return false;
	const currentItem = KinkyDungeonGetRestraintItem(newItem.Group);
	if (!currentItem) return false;

	if (typeof KDCanAddRestraint === 'function' && typeof KDRestraint === 'function') {
		const linkable = KDCanAddRestraint(KDRestraint(newItem), Boolean(typeof KDDebugLink !== 'undefined' && KDDebugLink), '', false, currentItem, true, true);
		return !linkable;
	}
	return true;
}

/**
 * Installs idempotent hooks on Kinky Dungeon's player equip, lock, NPC-restraint, and turn inputs.
 */
export function hookPlayerBondageInputs(): void {
	if (typeof KDInputTypes !== 'undefined') {
		const wrapEquip = (key: 'equip' | 'equipRestraintGeneric', kind: 'equip' | 'equipGeneric') => {
			const orig = KDInputTypes[key];
			if (!orig || (orig as any)._kdAnnieWrapped) return;
			const wrapped = function(data: any): string {
				if (!AnnieConfig.features.interruptiblePlayerBondage || _bypassSelfEquipHook) {
					return orig.apply(this, arguments as any);
				}
				if (isEquipBlockedOrAlreadyWorn(data)) {
					return '';
				}
				if (initiatePlayerSelfEquipChannel(data, kind)) {
					return '';
				}
				return orig.apply(this, arguments as any);
			};
			(wrapped as any)._kdAnnieWrapped = true;
			KDInputTypes[key] = wrapped;
		};

		wrapEquip('equip', 'equip');
		wrapEquip('equipRestraintGeneric', 'equipGeneric');

		if (KDInputTypes['lock'] && !(KDInputTypes['lock'] as any)._kdAnnieWrapped) {
			const origLock = KDInputTypes['lock'];
			const wrappedLock = function(data: any): string {
				if (!AnnieConfig.features.interruptiblePlayerBondage || _bypassSelfLockHook) {
					return origLock.apply(this, arguments as any);
				}
				interruptAutoBondageForTurnDecision('lock_switch');
				if (initiatePlayerLockChannel(data)) {
					return '';
				}
				return origLock.apply(this, arguments as any);
			};
			(wrappedLock as any)._kdAnnieWrapped = true;
			KDInputTypes['lock'] = wrappedLock;
		}

		if (KDInputTypes['addNPCRestraint'] && !(KDInputTypes['addNPCRestraint'] as any)._kdAnnieWrapped) {
			const origAddNpc = KDInputTypes['addNPCRestraint'];
			const wrappedAddNpc = function(data: any): string {
				if (
					!AnnieConfig.features.interruptiblePlayerBondage
					|| _bypassNpcCommitHook
					|| !data?.restraint
					|| !lookupTargetEntity(data.npc)
				) {
					return origAddNpc.apply(this, arguments as any);
				}
				if (initiatePlayerNpcRestraintChannel(data)) {
					return '';
				}
				return 'Fail';
			};
			(wrappedAddNpc as any)._kdAnnieWrapped = true;
			KDInputTypes['addNPCRestraint'] = wrappedAddNpc;
		}

		// Pause Auto-Bondage immediately when player picks any other turn input
		const wrapInterruptInput = (inputKey: string, checkFn?: (d: any) => boolean) => {
			const orig = KDInputTypes[inputKey];
			if (!orig || (orig as any)._kdAnnieInterruptWrapped) return;
			const wrapped = function(data: any): string {
				if (!checkFn || checkFn(data)) {
					interruptAutoBondageForTurnDecision(inputKey);
				}
				return orig.apply(this, arguments as any);
			};
			(wrapped as any)._kdAnnieInterruptWrapped = true;
			KDInputTypes[inputKey] = wrapped;
		};

		wrapInterruptInput('move', (d) => Boolean(d?.dir && (d.dir.x !== 0 || d.dir.y !== 0)));
		wrapInterruptInput('doattack');
		wrapInterruptInput('docapture');
		wrapInterruptInput('struggle');
		wrapInterruptInput('struggleCurse');
		wrapInterruptInput('tryCastSpell', (d) => d?.spellname !== 'Bondage');
		wrapInterruptInput('autoprune');
	}

	// Capture direct KDInputSetNPCRestraint calls (e.g., quick-bind via KDBondageSpell)
	if (typeof KDInputSetNPCRestraint === 'function' && !(KDInputSetNPCRestraint as any)._kdAnnieWrapped) {
		_origKDInputSetNPCRestraint = KDInputSetNPCRestraint;
		const wrappedSetNpc = function(data: any, container?: any, bypass = true): boolean {
			if (
				!AnnieConfig.features.interruptiblePlayerBondage
				|| _bypassNpcCommitHook
				|| !data?.restraint
				|| container
				|| !lookupTargetEntity(data.npc)
			) {
				return _origKDInputSetNPCRestraint.apply(this, arguments as any);
			}
			return initiatePlayerNpcRestraintChannel(data);
		};
		(wrappedSetNpc as any)._kdAnnieWrapped = true;
		KDInputSetNPCRestraint = wrappedSetNpc;
	}

	// Capture InventoryAction["Bondage"] clicks against adjacent enemy targets
	if (typeof KDInventoryAction !== 'undefined' && KDInventoryAction.Bondage?.click && !(KDInventoryAction.Bondage.click as any)._kdAnnieWrapped) {
		const origBondageClick = KDInventoryAction.Bondage.click;
		const wrappedBondageClick = function(player: any, item: any): any {
			if (!AnnieConfig.features.interruptiblePlayerBondage) {
				return origBondageClick.apply(this, arguments as any);
			}
			const nearby = typeof KDNearbyEnemies === 'function' && player ? KDNearbyEnemies(player.x, player.y, 1.5) : [];
			const itemDef = typeof KDRestraint === 'function' ? KDRestraint(item) : item;
			const target = nearby.find((e: any) => {
				if (e.id !== KDGameData?.BondageTarget) return false;
				if (typeof KDCanApplyBondageMsg === 'function') {
					return KDCanApplyBondageMsg(e, player, undefined, itemDef);
				}
				return getEnemyBondageReadiness(e, player).canTie;
			});
			if (target && initiatePlayerInvBondageChannel(target, item)) {
				return true;
			}
			return origBondageClick.apply(this, arguments as any);
		};
		(wrappedBondageClick as any)._kdAnnieWrapped = true;
		KDInventoryAction.Bondage.click = wrappedBondageClick;
	}

	// Allow restraining wounded (<=50% HP) or exposed enemies in both message and silent checks (incl. right-click Truss)
	const wrapCanApply = (origFn: any) => {
		const wrapped = function(
			target: any,
			player: any,
			extraCondition?: (t: any, p: any) => boolean,
			r?: any,
			allowSame?: boolean
		): boolean {
			const combinedExtra = (t: any, p: any): boolean =>
				Boolean(extraCondition && extraCondition(t, p))
				|| (AnnieConfig.features.woundedEnemyBondage && isEnemyWoundedOrVulnerableTieable(t, p));
			return origFn.call(this, target, player, combinedExtra, r, allowSame);
		};
		(wrapped as any)._kdAnnieWrapped = true;
		return wrapped;
	};

	if (typeof KDCanApplyBondageMsg === 'function' && !(KDCanApplyBondageMsg as any)._kdAnnieWrapped) {
		KDCanApplyBondageMsg = wrapCanApply(KDCanApplyBondageMsg);
	}
	if (typeof KDCanApplyBondage === 'function' && !(KDCanApplyBondage as any)._kdAnnieWrapped) {
		KDCanApplyBondage = wrapCanApply(KDCanApplyBondage);
	}
}

const _playerDamagedEnemyIds = new Set<number>();
const _capturedEnemyIds = new Set<number>();

/**
 * Resets per-run enemy loot tracking sets on new/loaded game.
 */
export function resetEnemyLootTracking(): void {
	_playerDamagedEnemyIds.clear();
	_capturedEnemyIds.clear();
}

/**
 * Records that the player dealt damage to an enemy (used to confirm player-caused kills).
 */
export function recordPlayerDamagedEnemy(enemy: any): void {
	if (enemy && typeof enemy.id === 'number') {
		_playerDamagedEnemyIds.add(enemy.id);
	}
}

/**
 * Marks an enemy as captured so its bindings stay on the captive instead of dropping as floor loot.
 */
export function handleEnemyCapturedBindings(enemy: any): void {
	if (!enemy || typeof enemy.id !== 'number') return;
	_capturedEnemyIds.add(enemy.id);

	// Prevent vanilla KDDropStolenItems from dropping our invBondage restraints off a captured target
	if (Array.isArray(enemy.annieInvBondageItems) && Array.isArray(enemy.items)) {
		for (const boundName of enemy.annieInvBondageItems) {
			const idx = enemy.items.indexOf(boundName);
			if (idx >= 0) {
				enemy.items.splice(idx, 1);
			}
		}
		enemy.annieInvBondageItems = [];
	}
	logDebug(`Captive [${enemy.id}] marked captured — keeping bindings on target.`);
}

/**
 * Drops all physical NPC restraints back onto the floor as loot when a bound target dies from our attack.
 */
export function handleEnemyKilledBindingsLoot(enemy: any): number {
	if (!AnnieConfig.features.returnBindingsOnKill || !enemy || enemy.player || typeof enemy.id !== 'number') {
		return 0;
	}

	// Never drop bindings if the target was captured/collected
	const isCaptured =
		_capturedEnemyIds.has(enemy.id)
		|| (enemy.flags && (enemy.flags.cap || 0) > 0)
		|| Boolean(typeof KDGameData !== 'undefined' && KDGameData?.Collection?.[String(enemy.id)]);
	if (isCaptured) {
		return 0;
	}

	// Only return bindings when the target died from our attack
	const killedByPlayer = (enemy.playerdmg || 0) > 0 || _playerDamagedEnemyIds.has(enemy.id);
	if (!killedByPlayer) {
		return 0;
	}

	const slotMap = typeof KDGetNPCRestraints === 'function'
		? KDGetNPCRestraints(enemy.id)
		: (typeof KDGameData !== 'undefined' ? KDGameData?.NPCRestraints?.[String(enemy.id)] : null);
	if (!slotMap || typeof slotMap !== 'object') {
		return 0;
	}

	const seenIds = new Set<string>();
	const drops: string[] = [];

	for (const [slotKey, item] of Object.entries<any>(slotMap)) {
		if (!item || item.conjured) continue;
		const dropName = item.inventoryVariant || item.name;
		if (!dropName) continue;

		const dedupeKey = typeof item.id === 'number' && item.id >= 0 ? `id:${item.id}` : `slot:${slotKey}:${dropName}`;
		if (seenIds.has(dedupeKey)) continue;
		seenIds.add(dedupeKey);
		drops.push(dropName);
	}

	if (drops.length === 0) return 0;

	const ground = typeof KDMapData !== 'undefined' ? KDMapData?.GroundItems : undefined;
	if (Array.isArray(ground)) {
		for (const name of drops) {
			ground.push({ x: enemy.x, y: enemy.y, name });
		}
	}

	// Clear slot bindings so they cannot double-drop
	if (typeof KDGameData !== 'undefined' && KDGameData?.NPCRestraints?.[String(enemy.id)]) {
		delete KDGameData.NPCRestraints[String(enemy.id)];
	} else if (typeof KDSetNPCRestraint === 'function') {
		for (const slotKey of Object.keys(slotMap)) {
			KDSetNPCRestraint(enemy.id, slotKey, undefined);
		}
	}

	logDebug(`Returned ${drops.length} binding(s) as loot from killed target [${enemy.id}]: ${drops.join(', ')}`);
	emitNarrative(`Your bindings scatter onto the floor from ${getEnemyDisplayName(enemy)}.`, '#ffdd88', 4, 2);
	return drops.length;
}

/**
 * Cleans up per-enemy damage/capture tracking once an entity is removed from the floor.
 */
export function cleanupEnemyTrackingOnRemove(enemy: any): void {
	if (!enemy || typeof enemy.id !== 'number') return;
	_playerDamagedEnemyIds.delete(enemy.id);
	_capturedEnemyIds.delete(enemy.id);
}
