/**
 * KDAnnieMods - Prison, Custody, Leash Pull & Parole Stealth Systems
 *
 * Integrates Annie's D&D multi-stage progression with Kinky Dungeon's
 * prison guards, uniforms, tether pulling, and parole stealth mechanics.
 */

import { AnnieConfig, logDebug } from './config';
import { checkLeashPull, getProficiencyBonus, rollD20 } from './dice';
import { getMindsetModifiers } from './goddess';
import {
	clearNonGuardChannelsOnJail,
	findActiveChannelByAttacker,
	findWornItem,
	startLockOrTightenChannel,
	startOrAdvanceChannel
} from './progressiveBondage';
import { awardEscapeXP, getAnnieSkills } from './skills';
import { getEnemyDisplayName } from './displayNames';

let _isSprintingThisMove = false;

function getPrisonerState(): string | undefined {
	return typeof KDGameData !== 'undefined' ? KDGameData?.PrisonerState : undefined;
}

function hasZeroResistance(): boolean {
	return typeof KinkyDungeonStatsChoice !== 'undefined'
		&& typeof KinkyDungeonStatsChoice.get === 'function'
		&& Boolean(KinkyDungeonStatsChoice.get('ZeroResistance'));
}

function setFlagCompat(flag: string, duration: number): void {
	if (typeof KinkyDungeonSetFlag === 'function') {
		KinkyDungeonSetFlag(flag, duration);
	} else if (typeof KinkyDungeonFlags !== 'undefined' && typeof KinkyDungeonFlags.set === 'function') {
		KinkyDungeonFlags.set(flag, duration);
	}
}

function hasFlagCompat(flag: string): boolean {
	return typeof KinkyDungeonFlags !== 'undefined'
		&& typeof KinkyDungeonFlags.get === 'function'
		&& Boolean(KinkyDungeonFlags.get(flag));
}

function getAllWornItems(): any[] {
	if (typeof KinkyDungeonAllRestraintDynamic === 'function') {
		return KinkyDungeonAllRestraintDynamic().map(e => e?.item || e).filter(Boolean);
	}
	if (typeof KinkyDungeonAllRestraint === 'function') {
		return KinkyDungeonAllRestraint();
	}
	return [];
}

function stampUnmarkedRestraints(sourcePrefix = 'jail'): number {
	let count = 0;
	for (const item of getAllWornItems()) {
		if (item && !item.annieData) {
			item.annieData = {
				appliedBy: sourcePrefix,
				isSelfBondage: false,
				dangerLevel: 1
			};
			count++;
		}
	}
	return count;
}

function getCurrentTickKey(): number {
	if (typeof (globalThis as any).KinkyDungeonCurrentTick === 'number') {
		return (globalThis as any).KinkyDungeonCurrentTick;
	}
	if (typeof KDGameData !== 'undefined' && typeof KDGameData?.JailTurns === 'number') {
		return KDGameData.JailTurns;
	}
	return 0;
}

function checkQuietParoleStrugglePass(): boolean {
	if (hasFlagCompat('annieStealthSlip')) return true;

	const tick = getCurrentTickKey();
	if (typeof KDGameData !== 'undefined' && KDGameData.AnnieQuietCheckTick === tick) {
		return Boolean(KDGameData.AnnieQuietCheckResult);
	}

	const worn = getAllWornItems();
	const hasLooseUnlocked = worn.some(r => r && !r.lock && (r.tightness || 0) <= 1);
	if (!hasLooseUnlocked) {
		return false;
	}

	const skills = getAnnieSkills();
	const mindset = getMindsetModifiers();
	const roll = rollD20() + getProficiencyBonus(skills.escapeLevel) + mindset.escapeAdrenalineMod;
	const passed = roll >= AnnieConfig.prison.parole.quietEscapeDC;

	if (typeof KDGameData !== 'undefined') {
		KDGameData.AnnieQuietCheckTick = tick;
		KDGameData.AnnieQuietCheckResult = passed;
	}
	if (passed) {
		setFlagCompat('annieStealthSlip', AnnieConfig.prison.parole.stealthSlipDuration);
	}
	return passed;
}

/**
 * Wraps KinkyDungeonMoveTo (to observe sprint intent) and KinkyDungeonUpdateTether
 * (to let Annie actively pull her leash free when stepping beyond tether limits).
 */
function hookMovementAndTether(): void {
	const g = globalThis as any;

	if (typeof g.KinkyDungeonMoveTo === 'function' && !g.KinkyDungeonMoveTo.__kdAnnieWrapped) {
		const origMoveTo = g.KinkyDungeonMoveTo;
		const wrappedMoveTo = function (this: any, moveX: number, moveY: number, willSprint: boolean, allowPass: boolean, sprintCost?: number) {
			const prev = _isSprintingThisMove;
			_isSprintingThisMove = Boolean(willSprint);
			try {
				return origMoveTo.apply(this, arguments);
			} finally {
				_isSprintingThisMove = prev;
			}
		};
		(wrappedMoveTo as any).__kdAnnieWrapped = true;
		g.KinkyDungeonMoveTo = wrappedMoveTo;
	}

	if (typeof g.KinkyDungeonUpdateTether === 'function' && !g.KinkyDungeonUpdateTether.__kdAnnieWrapped) {
		const origUpdateTether = g.KinkyDungeonUpdateTether;
		const wrappedUpdateTether = function (this: any, delta: number, Msg: boolean, Entity: any, xTo?: number, yTo?: number): boolean {
			const isPlayer = Boolean(Entity?.player || (typeof KinkyDungeonPlayerEntity !== 'undefined' && Entity === KinkyDungeonPlayerEntity));

			if (isPlayer && !Entity?.leash && typeof KDGameData !== 'undefined' && KDGameData.AnnieLeashPulls) {
				KDGameData.AnnieLeashPulls = 0;
			}

			if (
				AnnieConfig.features.leashPullEscape
				&& isPlayer
				&& Entity?.leash
				&& xTo !== undefined
				&& yTo !== undefined
				&& !hasFlagCompat('pulled')
				&& !hasZeroResistance()
			) {
				const leash = Entity.leash;
				let anchorX = leash.x ?? Entity.x ?? 0;
				let anchorY = leash.y ?? Entity.y ?? 0;
				let leasher: any = null;

				if (leash.entity) {
					leasher = typeof KDLookupID === 'function'
						? KDLookupID(leash.entity)
						: (typeof KinkyDungeonEntities !== 'undefined' ? KinkyDungeonEntities.find(e => e.id === leash.entity) : null);
					if (leasher) {
						anchorX = leasher.x;
						anchorY = leasher.y;
					}
				}

				const tetherLen = typeof leash.length === 'number' ? leash.length : 2;
				const nextChebyshev = Math.max(Math.abs(xTo - anchorX), Math.abs(yTo - anchorY));
				const nextEuclid = Math.hypot(xTo - anchorX, yTo - anchorY);
				const currEuclid = Math.hypot((Entity.x ?? 0) - anchorX, (Entity.y ?? 0) - anchorY);

				if (nextChebyshev > tetherLen && nextEuclid > currEuclid) {
					let collarItem: any = null;
					if (leash.restraintID && typeof KinkyDungeonAllRestraintDynamic === 'function') {
						collarItem = KinkyDungeonAllRestraintDynamic().find(inv => inv?.item?.id === leash.restraintID)?.item || null;
					}
					if (!collarItem && leash.restraintName) {
						collarItem = findWornItem(leash.restraintName);
					}
					const restraintDef = collarItem && typeof KDRestraint === 'function' ? (KDRestraint(collarItem) || collarItem) : collarItem;

					const skills = getAnnieSkills();
					const leasherPower = leasher ? (leasher.Enemy?.power || 2) : 0;
					const tightness = collarItem?.tightness || 0;
					const isSprinting = _isSprintingThisMove || Boolean(g.KinkyDungeonToggleAutoSprint);
					const pullStreak = typeof KDGameData !== 'undefined' ? (KDGameData.AnnieLeashPulls || 0) : 0;
					const state = getPrisonerState();
					const isJailed = state === 'jail' || state === 'parole';
					const leasherDisabled = Boolean(leasher && (leasher.stun > 0 || leasher.freeze > 0 || leasher.sleep > 0 || leasher.boundLevel > 0));

					const result = checkLeashPull(
						skills.escapeLevel,
						leasherPower,
						tightness,
						isSprinting,
						pullStreak,
						isJailed,
						leasherDisabled,
						restraintDef
					);

					if (result.success) {
						if (typeof KDBreakTether === 'function') {
							KDBreakTether(Entity);
						} else {
							delete Entity.leash;
						}
						if (typeof KDGameData !== 'undefined') {
							KDGameData.KinkyDungeonLeashedPlayer = 0;
							KDGameData.AnnieLeashPulls = 0;
						}
						if (leasher && !leasher.player) {
							leasher.stun = Math.max(leasher.stun || 0, 1);
						}

						awardEscapeXP(AnnieConfig.prison.leashPull.escapeXP, false, false, restraintDef);

						const holderName = leasher ? getEnemyDisplayName(leasher, '') : '';
						logDebug(`Leash pull succeeded (holder=${holderName || 'anchor'}, Roll ${result.roll} vs DC ${result.dc})`);
						if (typeof KinkyDungeonSendTextMessage === 'function') {
							const text = holderName
								? `*SNAP!* You wrench the leash free from ${holderName}, staggering them!`
								: `*SNAP!* You yank your tether loose from its anchor!`;
							KinkyDungeonSendTextMessage(6, text, '#88ff88', 2);
						}
						return false;
					} else {
						const nextStreak = pullStreak + 1;
						if (typeof KDGameData !== 'undefined') {
							KDGameData.AnnieLeashPulls = nextStreak;
						}
						setFlagCompat('leashtug', 3);

						const nextBonus = Math.min(AnnieConfig.prison.leashPull.maxTugBonus, nextStreak * AnnieConfig.prison.leashPull.progressiveTugBonus);
						logDebug(`Leash pull failed (Roll ${result.roll} vs DC ${result.dc}, streak=${nextStreak}, nextStrain=+${nextBonus})`);
						if (Msg !== false && typeof KinkyDungeonSendTextMessage === 'function') {
							KinkyDungeonSendTextMessage(
								5,
								`You strain against the leash, but it holds!`,
								'#ff8855',
								2
							);
						}
						return origUpdateTether.apply(this, arguments);
					}
				}
			}

			return origUpdateTether.apply(this, arguments);
		};
		(wrappedUpdateTether as any).__kdAnnieWrapped = true;
		g.KinkyDungeonUpdateTether = wrappedUpdateTether;
	}
}

/**
 * Wraps cell guard restraint actions (`jailAddRestraints`, `jailLockRestraints`)
 * and prison uniform application (`KDDoUniformApply`) under `features.progressivePrisonGuards`.
 */
function hookPrisonGuards(): void {
	const g = globalThis as any;

	if (g.KDGuardActions?.jailAddRestraints?.handle && !g.KDGuardActions.jailAddRestraints.handle.__kdAnnieWrapped) {
		const origJailAdd = g.KDGuardActions.jailAddRestraints.handle;
		const wrappedJailAdd = function (this: any, guard: any, xx: number, yy: number, delta: number) {
			const player = typeof KinkyDungeonPlayerEntity !== 'undefined' ? KinkyDungeonPlayerEntity : null;

			if (!AnnieConfig.features.progressivePrisonGuards || !player || !guard) {
				const res = origJailAdd.apply(this, arguments);
				stampUnmarkedRestraints(guard ? `guard_${guard.id}` : 'guard');
				return res;
			}

			const dist = Math.hypot((guard.x || 0) - player.x, (guard.y || 0) - player.y);
			const touchesPlayer = typeof KinkyDungeonCheckLOS === 'function'
				? KinkyDungeonCheckLOS(guard, player, dist, 1.5, false, false)
				: dist <= 1.5;

			if (!touchesPlayer) {
				if (typeof KDGameData !== 'undefined') {
					KDGameData.GuardTimer = Math.max(KDGameData.GuardTimer || 0, 7);
					KDGameData.GuardApplyTime = 0;
				}
				guard.gx = player.x;
				guard.gy = player.y;
				if (typeof KDUpdateMoveToEntity === 'function') KDUpdateMoveToEntity(guard);
				return;
			}

			if (typeof KDGameData !== 'undefined') {
				KDGameData.GuardTimer = Math.max(KDGameData.GuardTimer || 0, 7);
			}
			setFlagCompat('suspendJailTick', 2);

			const faction = typeof KDGetFaction === 'function' ? KDGetFaction(guard) : undefined;
			const activeChannel = findActiveChannelByAttacker(guard.id);

			if (activeChannel) {
				const restDef = typeof KDRestraintsByName !== 'undefined' && KDRestraintsByName[activeChannel.restraintName]
					? KDRestraintsByName[activeChannel.restraintName]
					: (typeof KinkyDungeonGetRestraintByName === 'function' ? KinkyDungeonGetRestraintByName(activeChannel.restraintName) : { name: activeChannel.restraintName });
				startOrAdvanceChannel(guard, player, restDef, activeChannel.lockType, activeChannel.faction || faction, {
					applyVariant: activeChannel.applyVariant,
					keep: activeChannel.keep,
					source: activeChannel.source || 'guard'
				});

				if (!findActiveChannelByAttacker(guard.id)) {
					guard.CurrentAction = 'jailWander';
					if (typeof KDGameData !== 'undefined') KDGameData.GuardApplyTime = 0;
				}
			} else {
				const jrest = typeof KinkyDungeonGetJailRestraintForGroup === 'function'
					? KinkyDungeonGetJailRestraintForGroup(guard.CurrentRestraintSwapGroup)
					: null;
				const newRestraint = jrest?.restraint;

				if (!newRestraint) {
					guard.CurrentAction = 'jailWander';
					if (typeof KDGameData !== 'undefined') KDGameData.GuardApplyTime = 0;
					if (typeof KinkyDungeonSendTextMessage === 'function') {
						KinkyDungeonSendTextMessage(4, `${getEnemyDisplayName(guard, 'The guard')} inspects your restraints and leaves them as they are.`, '#dddd88', 2);
					}
				} else {
					const isLockable = typeof KinkyDungeonIsLockable !== 'function' || KinkyDungeonIsLockable(newRestraint);
					const lockType = isLockable
						? (typeof KinkyDungeonGenerateLock === 'function'
							? KinkyDungeonGenerateLock(true, typeof KDGetEffLevel === 'function' ? KDGetEffLevel() : 1, false, undefined, { enemy: guard })
							: (newRestraint.DefaultLock || 'Padlock'))
						: '';
					const variantObj = jrest.variant && typeof KDApplyVariants !== 'undefined' ? KDApplyVariants[jrest.variant] : undefined;

					startOrAdvanceChannel(guard, player, newRestraint, lockType, faction, {
						applyVariant: variantObj,
						keep: true,
						source: 'guard'
					});
				}
			}

			guard.gx = player.x;
			guard.gy = player.y;
			if (typeof KDUpdateMoveToEntity === 'function') KDUpdateMoveToEntity(guard);
		};
		(wrappedJailAdd as any).__kdAnnieWrapped = true;
		g.KDGuardActions.jailAddRestraints.handle = wrappedJailAdd;
	}

	if (g.KDGuardActions?.jailLockRestraints?.handle && !g.KDGuardActions.jailLockRestraints.handle.__kdAnnieWrapped) {
		const origJailLock = g.KDGuardActions.jailLockRestraints.handle;
		const wrappedJailLock = function (this: any, guard: any, xx: number, yy: number, delta: number) {
			const player = typeof KinkyDungeonPlayerEntity !== 'undefined' ? KinkyDungeonPlayerEntity : null;

			if (!AnnieConfig.features.progressivePrisonGuards || !player || !guard) {
				return origJailLock.apply(this, arguments);
			}

			const dist = Math.hypot((guard.x || 0) - player.x, (guard.y || 0) - player.y);
			const touchesPlayer = typeof KinkyDungeonCheckLOS === 'function'
				? KinkyDungeonCheckLOS(guard, player, dist, 1.5, false, false)
				: dist <= 1.5;

			if (!touchesPlayer) {
				if (typeof KDGameData !== 'undefined') {
					KDGameData.GuardTimer = Math.max(KDGameData.GuardTimer || 0, 2);
					KDGameData.GuardApplyTime = 0;
				}
				guard.gx = player.x;
				guard.gy = player.y;
				if (typeof KDUpdateMoveToEntity === 'function') KDUpdateMoveToEntity(guard);
				return;
			}

			if (typeof KDGameData !== 'undefined') {
				KDGameData.GuardTimer = Math.max(KDGameData.GuardTimer || 0, 2);
			}
			setFlagCompat('suspendJailTick', 2);

			const faction = typeof KDGetFaction === 'function' ? KDGetFaction(guard) : undefined;
			const activeChannel = findActiveChannelByAttacker(guard.id);

			if (activeChannel) {
				const restDef = typeof KDRestraintsByName !== 'undefined' && KDRestraintsByName[activeChannel.restraintName]
					? KDRestraintsByName[activeChannel.restraintName]
					: (typeof KinkyDungeonGetRestraintByName === 'function' ? KinkyDungeonGetRestraintByName(activeChannel.restraintName) : { name: activeChannel.restraintName });
				startOrAdvanceChannel(guard, player, restDef, activeChannel.lockType, activeChannel.faction || faction, {
					source: activeChannel.source || 'guard'
				});
				if (!findActiveChannelByAttacker(guard.id)) {
					guard.CurrentAction = 'jailWander';
					if (typeof KDGameData !== 'undefined') KDGameData.GuardApplyTime = 0;
				}
			} else {
				const oldRestraintItem = typeof KinkyDungeonGetRestraintItem === 'function'
					? KinkyDungeonGetRestraintItem(guard.CurrentRestraintSwapGroup, guard.CurrentRestraintSwapIndex)
					: null;
				const oldDef = oldRestraintItem && typeof KDRestraint === 'function' ? KDRestraint(oldRestraintItem) : oldRestraintItem;

				if (oldRestraintItem && !oldRestraintItem.lock && oldDef && (typeof KinkyDungeonIsLockable !== 'function' || KinkyDungeonIsLockable(oldDef))) {
					const lockType = typeof KinkyDungeonGenerateLock === 'function'
						? KinkyDungeonGenerateLock(true, typeof KDGetEffLevel === 'function' ? KDGetEffLevel() : 1, false, undefined, { enemy: guard })
						: (oldDef.DefaultLock || 'Padlock');
					startLockOrTightenChannel(guard, player, oldRestraintItem, lockType, faction, 'guard');
					if (!findActiveChannelByAttacker(guard.id)) {
						guard.CurrentAction = 'jailWander';
						if (typeof KDGameData !== 'undefined') KDGameData.GuardApplyTime = 0;
					}
				} else {
					guard.CurrentAction = 'jailWander';
					guard.gx = guard.x;
					guard.gy = guard.y;
					if (typeof KDGameData !== 'undefined') KDGameData.GuardApplyTime = 0;
					return;
				}
			}

			guard.gx = player.x;
			guard.gy = player.y;
			if (typeof KDUpdateMoveToEntity === 'function') KDUpdateMoveToEntity(guard);
		};
		(wrappedJailLock as any).__kdAnnieWrapped = true;
		g.KDGuardActions.jailLockRestraints.handle = wrappedJailLock;
	}

	if (typeof g.KDDoUniformApply === 'function' && !g.KDDoUniformApply.__kdAnnieWrapped) {
		const origUniformApply = g.KDDoUniformApply;
		const wrappedUniformApply = function (this: any, player: any, guard: any, jailGroups: string[], lockType: string, power: number): string {
			if (!AnnieConfig.features.progressivePrisonGuards || !player || !guard || KinkyDungeonPlayerTags?.get?.('SpecialDress')) {
				const res = origUniformApply.apply(this, arguments);
				stampUnmarkedRestraints(guard ? `guard_${guard.id}` : 'uniform');
				return res;
			}

			const activeChannel = findActiveChannelByAttacker(guard.id);
			const faction = typeof KDAddFactionForEntity === 'function'
				? KDAddFactionForEntity(guard)
				: (typeof KDGetFaction === 'function' ? KDGetFaction(guard) : undefined);

			if (activeChannel) {
				const restDef = typeof KDRestraintsByName !== 'undefined' && KDRestraintsByName[activeChannel.restraintName]
					? KDRestraintsByName[activeChannel.restraintName]
					: (typeof KinkyDungeonGetRestraintByName === 'function' ? KinkyDungeonGetRestraintByName(activeChannel.restraintName) : { name: activeChannel.restraintName });
				startOrAdvanceChannel(guard, player, restDef, activeChannel.lockType || lockType, activeChannel.faction || faction, {
					applyVariant: activeChannel.applyVariant,
					keep: false,
					source: 'uniform'
				});
				return typeof KDCurrentPrisonState === 'function' ? KDCurrentPrisonState(player) : 'JailUniformApply';
			}

			const uniformCheck = typeof KDPrisonGetGroups === 'function'
				? KDPrisonGetGroups(player, jailGroups, lockType, power)
				: null;

			if (!uniformCheck || !uniformCheck.itemsToApply || uniformCheck.itemsToApply.length === 0) {
				return typeof KDPopSubstate === 'function' ? KDPopSubstate(player) : '';
			}

			const entry = uniformCheck.itemsToApply[0];
			const restraintDef = entry
				? (typeof KinkyDungeonGetRestraintByName === 'function'
					? KinkyDungeonGetRestraintByName(entry.item)
					: (typeof KDRestraintsByName !== 'undefined' ? KDRestraintsByName[entry.item] : null))
				: null;

			if (!restraintDef) {
				const res = origUniformApply.apply(this, arguments);
				stampUnmarkedRestraints(guard ? `guard_${guard.id}` : 'uniform');
				return res;
			}

			const variantObj = entry.variant && typeof KDApplyVariants !== 'undefined' ? KDApplyVariants[entry.variant] : undefined;
			startOrAdvanceChannel(guard, player, restraintDef, lockType, faction, {
				applyVariant: variantObj,
				keep: false,
				source: 'uniform'
			});

			return typeof KDCurrentPrisonState === 'function' ? KDCurrentPrisonState(player) : 'JailUniformApply';
		};
		(wrappedUniformApply as any).__kdAnnieWrapped = true;
		g.KDDoUniformApply = wrappedUniformApply;
	}
}

/**
 * Wraps KinkyDungeonAggroAction to enable quiet Escape counterplay during parole.
 */
function hookParoleAggro(): void {
	const g = globalThis as any;

	if (typeof g.KinkyDungeonAggroAction === 'function' && !g.KinkyDungeonAggroAction.__kdAnnieWrapped) {
		const origAggro = g.KinkyDungeonAggroAction;
		const wrappedAggro = function (this: any, action: string, data: any) {
			if (AnnieConfig.features.paroleStealthSlip && action === 'struggle' && getPrisonerState() === 'parole') {
				if (checkQuietParoleStrugglePass()) {
					const tick = getCurrentTickKey();
					const lastLog = typeof KDGameData !== 'undefined' ? KDGameData.AnnieLastStealthLogTurn : undefined;
					if (lastLog !== tick) {
						if (typeof KDGameData !== 'undefined') KDGameData.AnnieLastStealthLogTurn = tick;
						if (typeof KinkyDungeonSendTextMessage === 'function') {
							const watcherName = getEnemyDisplayName(data?.enemy, 'the guard');
							KinkyDungeonSendTextMessage(
								4,
								`You move subtly enough during parole that ${watcherName} suspects nothing.`,
								'#88ff88',
								2
							);
						}
					}
					return;
				}
			}

			return origAggro.apply(this, arguments);
		};
		(wrappedAggro as any).__kdAnnieWrapped = true;
		g.KinkyDungeonAggroAction = wrappedAggro;
	}
}

/**
 * Cleans up combat bondage channels, resets leash tension, and logs custody context when jailed.
 */
export function handleJailEventCleanup(): void {
	const cleared = clearNonGuardChannelsOnJail();
	if (typeof KDGameData !== 'undefined') {
		KDGameData.AnnieLeashPulls = 0;
	}
	const stamped = stampUnmarkedRestraints('jail');

	if (cleared > 0 || stamped > 0) {
		logDebug(`Jail cleanup: cleared=${cleared} combat channel(s), stamped=${stamped} custody restraint(s).`);
	}

	if (typeof KinkyDungeonSendTextMessage === 'function') {
		if (hasZeroResistance()) {
			KinkyDungeonSendTextMessage(5, 'You yield completely to your captors without a struggle.', '#e7a1ff', 2);
		} else {
			const mindset = getMindsetModifiers();
			if (mindset.prisonerMod >= 2) {
				KinkyDungeonSendTextMessage(5, 'Your Defiance steel sharpens behind bars — you resist every buckle and tighten.', '#88ddff', 2);
			} else if (mindset.ghostMod >= 2) {
				KinkyDungeonSendTextMessage(5, 'Submission settles over you in custody — locks and straps find little resistance.', '#e7a1ff', 2);
			}
		}
	}
}

/**
 * Cleans up active channels and resets leash tension on defeat.
 */
export function handleDefeatEventCleanup(): void {
	const cleared = clearNonGuardChannelsOnJail();
	if (typeof KDGameData !== 'undefined') {
		KDGameData.AnnieLeashPulls = 0;
	}
	const stamped = stampUnmarkedRestraints('defeat');

	if (cleared > 0 || stamped > 0) {
		logDebug(`Defeat cleanup: cleared=${cleared} channel(s), stamped=${stamped} restraint(s).`);
	}
}

/**
 * Installs all prison, tether, guard, and parole hooks safely and idempotently.
 */
export function registerPrisonMechanics(): void {
	hookMovementAndTether();
	hookPrisonGuards();
	hookParoleAggro();
}
