/**
 * KDAnnieMods - Skills & Level Progression System
 */

import { AnnieSkillsData } from './types';
import { AnnieConfig, logDebug } from './config';
import { calculateSynergyTransfer } from './dice';
import { getMindsetModifiers, getRestraintGoddessAffinity } from './goddess';
import { syncTrainingData } from './uiProgression';

const DEFAULT_SKILLS: AnnieSkillsData = {
	bondageXP: 0,
	bondageLevel: 1,
	escapeXP: 0,
	escapeLevel: 1,
	selfBondageXP: 0,
	selfBondageLevel: 1,
	fetishLevels: {}
};

/**
 * Accesses or initializes the AnnieSkills object stored in KDGameData
 */
export function getAnnieSkills(): AnnieSkillsData {
	if (typeof KDGameData !== 'undefined') {
		if (!KDGameData.AnnieSkills) {
			KDGameData.AnnieSkills = JSON.parse(JSON.stringify(DEFAULT_SKILLS));
		} else {
			KDGameData.AnnieSkills.selfBondageXP ??= 0;
			KDGameData.AnnieSkills.selfBondageLevel ??= 1;
			KDGameData.AnnieSkills.fetishLevels ??= {};
		}
		return KDGameData.AnnieSkills;
	}
	return DEFAULT_SKILLS;
}

const MATERIAL_TIER_THRESHOLDS = [25, 75, 150];

/**
 * Returns familiarity tier (0 to +3) for a restraint material domain.
 */
export function getMaterialDomainTier(domain: string): number {
	const xp = (getAnnieSkills().fetishLevels || {})[domain] || 0;
	let tier = 0;
	for (const threshold of MATERIAL_TIER_THRESHOLDS) {
		if (xp >= threshold) tier++;
	}
	return tier;
}

/**
 * Returns highest material mastery tier (0 to +3) among a restraint's goddess domains.
 */
export function getMaterialMasteryTier(restraint: any): number {
	if (!restraint) return 0;
	const { domains } = getRestraintGoddessAffinity(restraint);
	let best = 0;
	for (const domain of domains) {
		best = Math.max(best, getMaterialDomainTier(domain));
	}
	return best;
}

/**
 * Returns sorted material domains with at least some familiarity XP.
 */
export function getTopMaterialMasteries(limit = 3): Array<{ domain: string; xp: number; tier: number }> {
	const map = getAnnieSkills().fetishLevels || {};
	return Object.entries(map)
		.filter(([, xp]) => xp > 0)
		.map(([domain, xp]) => ({ domain, xp, tier: getMaterialDomainTier(domain) }))
		.sort((a, b) => b.xp - a.xp)
		.slice(0, limit);
}

/**
 * Handicap offset (0 to 3 turns) from Self-Bondage mastery when tying oneself while hands/arms are bound.
 */
export function getSelfBondageDeftnessReduction(): number {
	const level = getAnnieSkills().selfBondageLevel || 1;
	return Math.floor((level - 1) / 3);
}

function awardMaterialMasteryXP(restraint: any, xp: number): void {
	if (!restraint || xp <= 0) return;
	const skills = getAnnieSkills();
	const { domains } = getRestraintGoddessAffinity(restraint);
	for (const domain of domains) {
		skills.fetishLevels[domain] = (skills.fetishLevels[domain] || 0) + xp;
	}
}

function awardSelfBondageXP(rawXP: number, selfMult: number): void {
	const skills = getAnnieSkills();
	const gained = Math.round(rawXP * selfMult);
	if (gained <= 0) return;
	skills.selfBondageXP += gained;
	const nextLevel = checkLevelUp(skills.selfBondageXP, skills.selfBondageLevel);
	if (nextLevel > skills.selfBondageLevel) {
		skills.selfBondageLevel = nextLevel;
		if (typeof KinkyDungeonSendTextMessage === 'function') {
			KinkyDungeonSendTextMessage(
				5,
				`[Self-Bondage Mastery] Level ${skills.selfBondageLevel}! Even hampered, your fingers find every buckle and knot cleanly.`,
				'#ff99cc',
				3
			);
		}
	}
}

/**
 * Checks for level-up based on XP thresholds
 */
function checkLevelUp(currentXP: number, currentLevel: number): number {
	const thresholds = AnnieConfig.xp.levelThresholds;
	let newLevel = currentLevel;
	for (let lvl = thresholds.length; lvl >= 1; lvl--) {
		if (currentXP >= thresholds[lvl - 1]) {
			newLevel = lvl;
			break;
		}
	}
	return newLevel;
}

/**
 * Award Bondage XP with self-bondage penalties, Goddess affinity, and cross-progression synergy
 */
export function awardBondageXP(rawXP: number, isSelfBondage: boolean, isSynergy = false, restraint?: any): void {
	const skills = getAnnieSkills();
	const baseMult = isSelfBondage ? AnnieConfig.xp.selfBondageBondageMult : 1.0;

	let divineMult = 1.0;
	let selfBondageMult = 1.0;
	if (!isSynergy) {
		const mindset = getMindsetModifiers();
		divineMult *= mindset.bondageXpMult;
		selfBondageMult = mindset.selfBondageXpMult;
		if (restraint) {
			const affinity = getRestraintGoddessAffinity(restraint);
			if (affinity.dndMod > 0) {
				divineMult += affinity.dndMod * 0.08;
			}
		}
	}

	const gainedXP = Math.round(rawXP * baseMult * divineMult);
	if (gainedXP <= 0) return;

	skills.bondageXP += gainedXP;
	const nextLevel = checkLevelUp(skills.bondageXP, skills.bondageLevel);

	if (nextLevel > skills.bondageLevel) {
		skills.bondageLevel = nextLevel;
		if (typeof KinkyDungeonSendTextMessage === 'function') {
			KinkyDungeonSendTextMessage(
				5,
				`[Bondage Mastery] Level ${skills.bondageLevel}! Your hands cinch and wrap with cruel, breathtaking precision.`,
				'#ffaa00',
				3
			);
		}
	}

	if (!isSynergy) {
		if (isSelfBondage) {
			awardSelfBondageXP(rawXP, selfBondageMult);
		}
		if (restraint) {
			awardMaterialMasteryXP(restraint, gainedXP);
		}
	}

	syncTrainingData();

	// Trigger Cross-Progression synergy only for real primary actions
	if (!isSelfBondage && !isSynergy && gainedXP > 0) {
		const synergy = calculateSynergyTransfer(gainedXP);
		if (synergy.transferXP > 0) {
			awardEscapeXP(synergy.transferXP, false, true);
			if (synergy.transferXP >= 5) {
				logDebug(`[Cross-Training] Bondage -> +${synergy.transferXP} Escape XP (${Math.round(synergy.percent * 100)}%, roll=${synergy.roll})`);
			}
		}
	}
}

/**
 * Award Escape XP with provenance penalty, Prisoner/Goddess affinity, and cross-progression synergy
 */
export function awardEscapeXP(rawXP: number, isFromSelfRestraint: boolean, isSynergy = false, restraint?: any): void {
	const skills = getAnnieSkills();
	const baseMult = isFromSelfRestraint ? AnnieConfig.xp.selfBondageEscapeMult : 1.0;

	let divineMult = 1.0;
	if (!isSynergy) {
		const mindset = getMindsetModifiers();
		divineMult *= mindset.evasionXpMult;
		if (restraint) {
			const affinity = getRestraintGoddessAffinity(restraint);
			if (affinity.dndMod > 0) {
				divineMult += affinity.dndMod * 0.08;
			}
		}
	}

	const gainedXP = Math.round(rawXP * baseMult * divineMult);
	if (gainedXP <= 0) return;

	skills.escapeXP += gainedXP;
	const nextLevel = checkLevelUp(skills.escapeXP, skills.escapeLevel);

	if (nextLevel > skills.escapeLevel) {
		skills.escapeLevel = nextLevel;
		if (typeof KinkyDungeonSendTextMessage === 'function') {
			KinkyDungeonSendTextMessage(
				5,
				`[Escape Mastery] Level ${skills.escapeLevel}! Your body wriggles free with thrilling, supple contortion.`,
				'#55ffff',
				3
			);
		}
	}

	if (!isSynergy && restraint) {
		awardMaterialMasteryXP(restraint, gainedXP);
	}

	syncTrainingData();

	// Trigger Cross-Progression synergy into Bondage
	if (!isFromSelfRestraint && !isSynergy && gainedXP > 0) {
		const synergy = calculateSynergyTransfer(gainedXP);
		if (synergy.transferXP > 0) {
			awardBondageXP(synergy.transferXP, false, true);
			if (synergy.transferXP >= 5) {
				logDebug(`[Cross-Training] Escape -> +${synergy.transferXP} Bondage XP (${Math.round(synergy.percent * 100)}%, roll=${synergy.roll})`);
			}
		}
	}
}
