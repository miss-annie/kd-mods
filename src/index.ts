/**
 * KDAnnieMods - Main Entry Point & Hook Initializer
 */

import { AnnieConfig, logDebug } from './config';
import { getProficiencyBonus, rollD20 } from './dice';
import { getMindsetModifiers, getRestraintGoddessAffinity } from './goddess';
import { awardBondageXP, awardEscapeXP, getAnnieSkills, getMaterialMasteryTier } from './skills';
import {
	attemptSprintSlipLooseStage2,
	clearEnemyChannelsByAttacker,
	interruptAttackerStage1OnHit,
	interruptEnemyChannelByRestraint,
	processTurnTickChannels,
	startOrAdvanceChannel
} from './progressiveBondage';
import { registerModConfig } from './modConfig';
import {
	advanceActivePlayerChannelsOnTick,
	cleanupEnemyTrackingOnRemove,
	getPlayerChannels,
	getPrimaryPlayerChannel,
	handleEnemyCapturedBindings,
	handleEnemyKilledBindingsLoot,
	hookPlayerBondageInputs,
	interruptAutoBondageForTurnDecision,
	isAutoBondageEnabled,
	isNpcDirectCommitBypassActive,
	onPlayerRestraintRemoved,
	pausePlayerChannel,
	processPlayerBondageTick,
	recordPlayerDamagedEnemy,
	resetEnemyLootTracking,
	resumePlayerChannel,
	setAutoBondageEnabled,
	stopPlayerChannel,
	toggleAutoBondage
} from './playerBondage';
import { registerBondageControlsUI } from './uiBondageControls';
import { handleDefeatEventCleanup, handleJailEventCleanup, registerPrisonMechanics } from './prison';
import { registerProgressionUI } from './uiProgression';

console.log('[KDAnnieMods] Initializing Progressive Multi-Stage Restraints, Goddess Affinities & Skills Mod...');

/**
 * Hook into KDRunBondageResist to intercept instant enemy bondage attacks
 */
function hookBondageResist(): void {
	if (typeof KDRunBondageResist !== 'function') {
		console.warn('[KDAnnieMods] KDRunBondageResist not found. Will retry on afterNewGame/afterLoadGame.');
		return;
	}

	// Avoid double-wrapping
	if ((KDRunBondageResist as any)._kdAnnieHooked) {
		return;
	}

	const originalKDRunBondageResist = KDRunBondageResist;
	const hooked = function(
		enemy: any,
		faction: string,
		restraintsToAdd: { r: any; v: any; iv: string }[],
		blockFunction: any,
		restraintFromInventory?: string[],
		spell?: any,
		Lock?: string,
		Keep?: boolean,
		ignoreResist?: number
	) {
		// If no restraints to add or block happened, defer to original logic
		if (!restraintsToAdd || restraintsToAdd.length === 0) {
			return originalKDRunBondageResist.apply(this, arguments as any);
		}

		// Calculate block / resistance check using original logic
		let restraintblock = typeof KDCalcRestraintBlock === 'function' ? KDCalcRestraintBlock() : 0;
		if (ignoreResist) {
			restraintblock = Math.max(0, restraintblock - ignoreResist);
		}

		// If blocked by player stats/shields, let original function handle text & block
		if (restraintblock && KDRandom() >= restraintblock) {
			return originalKDRunBondageResist.apply(this, arguments as any);
		}

		// Target restraint to apply progressively
		const targetEntry = restraintsToAdd[0];
		if (targetEntry && targetEntry.r) {
			const lockType = enemy?.Enemy?.useLock || targetEntry.r.DefaultLock || Lock || 'Padlock';
			startOrAdvanceChannel(enemy, KinkyDungeonPlayerEntity, targetEntry.r, lockType, faction);
			return [targetEntry];
		}

		return originalKDRunBondageResist.apply(this, arguments as any);
	};

	(hooked as any)._kdAnnieHooked = true;
	KDRunBondageResist = hooked;

	console.log('[KDAnnieMods] Successfully hooked KDRunBondageResist with progressive channel engine.');
}

/**
 * Helper to register a callback into KDEventMapGeneric
 */
function registerGenericListener(event: string, key: string, callback: (e: string, data: any) => void): void {
	if (typeof KDEventMapGeneric !== 'undefined') {
		if (!KDEventMapGeneric[event]) {
			KDEventMapGeneric[event] = {};
		}
		KDEventMapGeneric[event][key] = callback;
	}
}

/**
 * Applies Escape Mastery, Prisoner Adrenaline, and Goddess Material bonuses to struggle chances
 */
function handlePerksStruggleCalc(data: any): void {
	if (!data || !data.restraint || data.escapeChance <= 0) return;

	const skills = getAnnieSkills();
	const escapePB = getProficiencyBonus(skills.escapeLevel);
	const mindset = getMindsetModifiers();
	const affinity = getRestraintGoddessAffinity(data.restraint);

	// 1. Escape Mastery proficiency bonus (+2% at Lv1-2 up to +10% at Lv9-10)
	let bonus = (escapePB - 1) * 0.02;

	// 2. Prisoner Defiance Adrenaline when low stamina (< 50%)
	if (mindset.escapeAdrenalineMod > 0 && typeof KinkyDungeonStatStamina === 'number' && typeof KinkyDungeonStatStaminaMax === 'number') {
		const stamRatio = KinkyDungeonStatStamina / Math.max(1, KinkyDungeonStatStaminaMax);
		if (stamRatio < 0.50) {
			bonus += mindset.escapeAdrenalineMod * 0.025;
		}
	}

	// 3. Goddess material synergy + Material Familiarity + Frustration desperation
	bonus += affinity.dndMod * 0.015;
	bonus += mindset.desperateStruggleBonus * 0.02;
	bonus += getMaterialMasteryTier(data.restraint) * 0.015;

	data.escapeChance = Math.max(0.01, data.escapeChance + bonus);
}

/**
 * Applies Escape Mastery stamina conservation and Metal Goddess lockpicking precision
 */
function handleBeforeStruggleCalc(data: any): void {
	if (!data || !data.restraint) return;

	const skills = getAnnieSkills();
	const escapePB = getProficiencyBonus(skills.escapeLevel);

	// Reduce stamina drain (negative data.cost) up to 30% at high Escape Mastery
	if (typeof data.cost === 'number' && data.cost < 0) {
		const reduction = Math.min(0.30, Math.max(0, escapePB - 2) * 0.075);
		data.cost *= (1 - reduction);
	}

	// Goddess of Metal favor sharpens lockpicking & unlocking tool efficiency
	if (data.struggleType === 'Pick' || data.struggleType === 'Unlock') {
		const affinity = getRestraintGoddessAffinity(data.restraint);
		if (affinity.domains.includes('Metal') && affinity.dndMod > 0) {
			data.toolBonus = (data.toolBonus || 0) + affinity.dndMod * 0.05;
		}
	}
}

/**
 * Awards Escape Mastery XP when struggling out of restraints (respecting self-bondage provenance)
 */
function handleStruggleResolution(data: any): void {
	if (!data || !data.restraint) return;

	const isSelfBondage = Boolean(data.restraint?.annieData?.isSelfBondage);
	const def = typeof KDRestraint === 'function' ? KDRestraint(data.restraint) : data.restraint;
	const power = Math.max(1, def?.power || 2);

	if (data.result === 'Success') {
		const rawXP = Math.max(15, Math.min(65, Math.round(power * 8)));
		awardEscapeXP(rawXP, isSelfBondage, false, data.restraint);
		onPlayerRestraintRemoved(data.restraint);
		interruptEnemyChannelByRestraint(data.restraint);

		const restraintName = typeof KDGetRestraintName === 'function'
			? KDGetRestraintName(data.restraint)
			: (def?.name || data.restraint?.name || 'restraint');

		let quietParole = false;
		if (
			AnnieConfig.features.paroleStealthSlip
			&& typeof KDGameData !== 'undefined'
			&& KDGameData?.PrisonerState === 'parole'
			&& !data.restraint?.lock
			&& (data.restraint?.tightness || 0) <= 1
		) {
			const skills = getAnnieSkills();
			const mindset = getMindsetModifiers();
			const quietRoll = rollD20() + getProficiencyBonus(skills.escapeLevel) + mindset.escapeAdrenalineMod;
			if (quietRoll >= AnnieConfig.prison.parole.quietEscapeDC) {
				quietParole = true;
				if (typeof KinkyDungeonSetFlag === 'function') {
					KinkyDungeonSetFlag('annieStealthSlip', AnnieConfig.prison.parole.stealthSlipDuration);
				} else if (typeof KinkyDungeonFlags !== 'undefined' && typeof KinkyDungeonFlags.set === 'function') {
					KinkyDungeonFlags.set('annieStealthSlip', AnnieConfig.prison.parole.stealthSlipDuration);
				}
			}
		}

		logDebug(`Struggle succeeded on ${restraintName} (+${rawXP} Escape XP, quietParole=${quietParole})`);
		if (quietParole && typeof KinkyDungeonSendTextMessage === 'function') {
			KinkyDungeonSendTextMessage(4, `You ease free of ${restraintName} without raising an alarm!`, '#55ffff', 2);
		}
	} else if (data.result === 'Fail' || data.result === 'Barely') {
		// Small trickle for earnest struggles against enemy bindings
		awardEscapeXP(3, isSelfBondage, false, data.restraint);
	}
}

/**
 * Applies Bondage Mastery & Goddess Material affinity when tying up enemies
 */
function handleBindEnemy(data: any): void {
	if (!data) return;

	const skills = getAnnieSkills();
	const bondagePB = getProficiencyBonus(skills.bondageLevel);
	const affinity = getRestraintGoddessAffinity(data.type);

	// Scale binding amount by Bondage Mastery (+8% per PB over 2, up to +32%) + Goddess favor (+6% per tier)
	const skillMult = 1 + Math.max(0, bondagePB - 2) * 0.08;
	const divineMult = Math.max(0.75, 1 + affinity.dndMod * 0.06);
	const totalMult = skillMult * divineMult;

	if (typeof data.amount === 'number' && data.amount > 0) {
		data.amount *= totalMult;
	}
	if (typeof data.specialAmount === 'number' && data.specialAmount > 0) {
		data.specialAmount *= totalMult;
	}

	const baseBind = Math.max(data.amount || 0, data.specialAmount || 0);
	if (baseBind > 0) {
		const rawXP = Math.max(10, Math.min(50, Math.round(baseBind * 12)));
		awardBondageXP(rawXP, false, false, data.type);

		if (totalMult >= 1.15) {
			logDebug(`Bind enemy scaled to ${Math.round(totalMult * 100)}% effectiveness (+${rawXP} Bondage XP)`);
		}
	}
}

/**
 * Register Gameplay Mechanics & Progression Hooks
 */
function registerGameplayEventListeners(): void {
	registerGenericListener('perksStruggleCalc', 'KDAnnieStrugglePerks', (_e, data) => {
		handlePerksStruggleCalc(data);
	});

	registerGenericListener('beforeStruggleCalc', 'KDAnnieBeforeStruggle', (_e, data) => {
		handleBeforeStruggleCalc(data);
	});

	registerGenericListener('struggle', 'KDAnnieStruggleXP', (_e, data) => {
		handleStruggleResolution(data);
	});

	registerGenericListener('bindEnemy', 'KDAnnieBindEnemy', (_e, data) => {
		handleBindEnemy(data);
	});

	registerGenericListener('postApplyNPC', 'KDAnnieBindNPC', (_e, data) => {
		if (data?.newitem && !isNpcDirectCommitBypassActive()) {
			awardBondageXP(25, false, false, data.newitem);
		}
	});

	registerGenericListener('beforeMove', 'KDAnnieInterruptMove', () => {
		interruptAutoBondageForTurnDecision('beforeMove');
	});

	registerGenericListener('beforeDamage', 'KDAnnieInterruptDamage', (_e, data) => {
		if (!data || !data.entity || data.entity === KinkyDungeonPlayerEntity || data.entity?.player) {
			interruptAutoBondageForTurnDecision('damage');
		}
	});

	registerGenericListener('afterDamageEnemy', 'KDAnnieCounterplayHit', (_e, data) => {
		if (!data?.miss && data?.enemy && (!data.faction || data.faction === 'Player')) {
			interruptAttackerStage1OnHit(data.enemy, data.dmg || 0);
			if ((data.dmg || 0) > 0) {
				recordPlayerDamagedEnemy(data.enemy);
			}
		}
	});

	registerGenericListener('capture', 'KDAnnieClearAttacker_capture', (_e, data) => {
		clearEnemyChannelsByAttacker(data?.enemy?.id);
		handleEnemyCapturedBindings(data?.enemy);
	});

	registerGenericListener('kill', 'KDAnnieClearAttacker_kill', (_e, data) => {
		clearEnemyChannelsByAttacker(data?.enemy?.id);
		handleEnemyKilledBindingsLoot(data?.enemy);
	});

	registerGenericListener('removeEnemy', 'KDAnnieClearAttacker_removeEnemy', (_e, data) => {
		clearEnemyChannelsByAttacker(data?.enemy?.id);
		cleanupEnemyTrackingOnRemove(data?.enemy);
	});

	registerGenericListener('playerMove', 'KDAnniePlayerMove', (_e, data) => {
		if (data && data.sprint && !data.cancelmove && data.willing !== false) {
			attemptSprintSlipLooseStage2(true);
		}
	});

	registerGenericListener('jail', 'KDAnnieJail', () => {
		handleJailEventCleanup();
	});

	registerGenericListener('defeat', 'KDAnnieDefeat', () => {
		handleDefeatEventCleanup();
	});
}

function handleWorldTick(): void {
	processPlayerBondageTick();
	processTurnTickChannels();
	advanceActivePlayerChannelsOnTick();
}

function initializeModHooks(): void {
	registerModConfig();
	hookBondageResist();
	hookPlayerBondageInputs();
	registerPrisonMechanics();
	getAnnieSkills();
	registerGameplayEventListeners();
	registerProgressionUI();
	registerBondageControlsUI();
}

/**
 * Register Game Event Listeners
 */
function registerEventListeners(): void {
	// 1. Hook turn ticks via KDEventMapGeneric
	registerGenericListener('tick', 'KDAnnieTick', () => {
		handleWorldTick();
	});

	// 2. Hook afterNewGame
	registerGenericListener('afterNewGame', 'KDAnnieNewGame', () => {
		resetEnemyLootTracking();
		initializeModHooks();
		if (AnnieConfig.debugLog) {
			console.log('[KDAnnieMods] New Game started. Progressive Restraints, Goddesses, Prison & Interruptible Bondage active.');
		}
	});

	// 3. Hook afterLoadGame
	registerGenericListener('afterLoadGame', 'KDAnnieLoadGame', () => {
		resetEnemyLootTracking();
		initializeModHooks();
		if (AnnieConfig.debugLog) {
			console.log('[KDAnnieMods] Game loaded. Progressive Restraints, Goddesses, Prison & Interruptible Bondage active.');
		}
	});

	registerGameplayEventListeners();

	// Fallback for KinkyDungeonAddListener if supported
	if (typeof KinkyDungeonAddListener === 'function') {
		KinkyDungeonAddListener('tick', () => {
			handleWorldTick();
		});

		KinkyDungeonAddListener('afterNewGame', () => {
			initializeModHooks();
		});

		KinkyDungeonAddListener('afterLoadGame', () => {
			initializeModHooks();
		});
	}
}

// Initial hook and registration attempts at load time
initializeModHooks();
registerEventListeners();

// Expose player bondage & UI control helpers globally for debugging / external hotkeys
(globalThis as any).KDAnnieBondage = {
	getChannels: getPlayerChannels,
	getPrimaryChannel: getPrimaryPlayerChannel,
	pause: pausePlayerChannel,
	resume: resumePlayerChannel,
	stop: stopPlayerChannel,
	toggleAuto: toggleAutoBondage,
	isAutoEnabled: isAutoBondageEnabled,
	setAutoEnabled: setAutoBondageEnabled
};

console.log('[KDAnnieMods] Progressive Multi-Stage Restraints, Goddesses & Interruptible Bondage UI fully loaded.');
