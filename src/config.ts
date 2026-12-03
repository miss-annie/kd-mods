/**
 * KDAnnieMods - Configuration and Balance Constants
 */

import { RestraintSize } from './types';

export const AnnieConfig = {
	// Base Stage Durations (in turns/ticks)
	stageDurations: {
		apply: 2,               // Base turns to fit/position restraint
		lock: 2,                // Base turns to click padlock/lock
		tightenBySize: {
			small: 2,           // Cuffs, collars, gags, plugs
			medium: 3,          // Harnesses, belts, thigh straps, ropes
			large: 4,           // Armbinders, boxbinders, straitjackets
			complex: 5          // Heavy full-body suits, sleep bags, mummy wraps
		} as Record<RestraintSize, number>
	},

	// XP & Progression Constants
	xp: {
		synergyMaxPercent: 0.25,        // Max 25% cross-progression synergy
		selfBondageBondageMult: 0.15,   // Only 15% Bondage XP from self-application
		selfBondageEscapeMult: 0.10,    // Only 10% Escape XP from escaping self-applied restraints
		stageXpWeights: {
			apply: 0.20,                // 20% XP upon fitting
			tighten: 0.35,              // 35% XP upon tightening
			lock: 0.45                  // 45% XP upon locking
		},
		levelThresholds: [
			0,       // Level 1
			200,     // Level 2
			500,     // Level 3
			900,     // Level 4
			1400,    // Level 5
			2000,    // Level 6
			2800,    // Level 7
			3800,    // Level 8
			5000,    // Level 9
			6500     // Level 10
		]
	},

	// D&D Modifiers & DCs
	dnd: {
		baseRetentionDC: 10,
		sprintStaminaCost: 10,
		sprintAdvantageBonus: 5
	},

	// Runtime feature flags (can be toggled live via globalThis.KDAnnieConfig.features)
	features: {
		progressivePrisonGuards: true,
		prisonVulnerability: true,
		leashPullEscape: true,
		paroleStealthSlip: true,
		interruptiblePlayerBondage: true,
		enemyCounterplay: true,
		attemptDecay: true,
		woundedEnemyBondage: true,
		rightClickBindAttacks: true,
		returnBindingsOnKill: true,
		progressiveLivingRestraints: true
	},

	// Player-initiated interruptible bondage & Auto-Bondage settings
	bondage: {
		autoBondageDefault: false,
		victimEscapeBaseDC: 11,
		victimLooseStage2EscapeBonus: 3,
		decay: {
			noviceMaxLevel: 2,
			noviceInterval: 2,
			noviceAmount: 1,
			practicedMaxLevel: 6,
			practicedInterval: 1,
			practicedAmount: 1,
			masterInterval: 1,
			masterAmount: 2
		}
	},

	// UI & hotkey settings
	ui: {
		hotkeysEnabled: true,
		hotkeys: {
			continue: 'Y',
			pause: 'U',
			stop: 'Delete',
			toggleAuto: ';'
		}
	},

	// Prison, custody, and leash mechanics tuning
	prison: {
		vulnerability: {
			zeroResistanceScore: 0.85,
			furnitureBonus: 0.60,
			jailBonus: 0.45,
			paroleBonus: 0.25,
			chaseBonus: 0.0,
			prisonerDefianceOffset: 0.15,
			ghostSerenityBonus: 0.10,
			highSecurityThreshold: 50,
			highSecurityBonus: 0.10
		},
		leashPull: {
			baseDC: 12,
			jailDCModifier: 2,
			leasherDisabledModifier: -4,
			sprintBonus: 5,
			progressiveTugBonus: 2,
			maxTugBonus: 6,
			escapeXP: 25
		},
		parole: {
			quietEscapeDC: 12,
			cooldownTurns: 8,
			stealthSlipDuration: 2
		}
	},

	// Restraint Group Size Mapping
	groupSizes: {
		ItemMouth: 'small',
		ItemMouth2: 'small',
		ItemMouth3: 'small',
		ItemHead: 'small',
		ItemEars: 'small',
		ItemEyes: 'small',
		ItemNeck: 'small',
		ItemArms: 'large',
		ItemHands: 'small',
		ItemLegs: 'medium',
		ItemFeet: 'small',
		ItemBoots: 'small',
		ItemPelvis: 'medium',
		ItemTorso: 'medium',
		ItemDevices: 'large',
		ItemVulva: 'small',
		ItemVulvaPiercings: 'small',
		ItemButt: 'small',
		ItemBreast: 'small'
	} as Record<string, RestraintSize>,

	debugLog: true
};

// Expose configuration globally for runtime feature-flag toggling
(globalThis as any).KDAnnieConfig = AnnieConfig;

/**
 * Emits internal stage/roll/channel telemetry only when debug logging is enabled.
 */
export function logDebug(message: string): void {
	if (AnnieConfig.debugLog) {
		console.log(`[KDAnnieMods] ${message}`);
	}
}

/**
 * Determine restraint size by group name and tags
 */
export function getRestraintSize(restraint: any): RestraintSize {
	if (!restraint) return 'small';
	const name = (restraint.name || '').toLowerCase();
	const group = restraint.Group || '';

	if (name.includes('suit') || name.includes('sleep') || name.includes('mummy')) {
		return 'complex';
	}
	if (name.includes('armbinder') || name.includes('boxbinder') || name.includes('straitjacket') || name.includes('heavy')) {
		return 'large';
	}
	if (AnnieConfig.groupSizes[group]) {
		return AnnieConfig.groupSizes[group];
	}
	return 'medium';
}
