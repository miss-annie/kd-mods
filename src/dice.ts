/**
 * KDAnnieMods - D&D Dice & Contested Check System
 */

import { AnnieConfig } from './config';
import { getMindsetModifiers, getRestraintGoddessAffinity } from './goddess';

/**
 * Roll a standard d20, optionally with Advantage or Disadvantage
 */
export function rollD20(advantage = false, disadvantage = false): number {
	const roll1 = Math.floor(KDRandom() * 20) + 1;
	if (advantage && !disadvantage) {
		const roll2 = Math.floor(KDRandom() * 20) + 1;
		return Math.max(roll1, roll2);
	}
	if (disadvantage && !advantage) {
		const roll2 = Math.floor(KDRandom() * 20) + 1;
		return Math.min(roll1, roll2);
	}
	return roll1;
}

/**
 * Standard D&D 5e Proficiency Bonus calculation by level (1 to 10)
 */
export function getProficiencyBonus(level: number): number {
	if (level <= 2) return 2;
	if (level <= 4) return 3;
	if (level <= 6) return 4;
	if (level <= 8) return 5;
	return 6;
}

/**
 * Synergy Cross-Progression d20 Roll
 * Transfers between 5% and 25% of gained XP into the complementary skill.
 * Ghost (Submission) favor increases the synergy roll bonus.
 */
export function calculateSynergyTransfer(primaryXP: number, bonusMod?: number): { transferXP: number; percent: number; roll: number } {
	const roll = rollD20();
	const effectiveBonus = bonusMod !== undefined ? bonusMod : getMindsetModifiers().synergyBonusMod;
	const totalRoll = Math.max(1, Math.min(20, roll + effectiveBonus));

	// Linear interpolation: roll 1 = 5%, roll 20 = 25%
	const percent = Math.min(AnnieConfig.xp.synergyMaxPercent, 0.05 + ((totalRoll - 1) / 19) * 0.20);
	const transferXP = Math.round(primaryXP * percent);

	return { transferXP, percent, roll };
}

/**
 * Contested check when target steps away or sprints during Stage 1 (Apply)
 * Incorporates Goddess Material Affinity and Prisoner (Defiance) Adrenaline.
 */
export function checkSprintSlip(
	targetEscapeLevel: number,
	binderBondageLevel: number,
	progressRatio: number,
	isSprinting: boolean,
	restraint?: any,
	isPlayerTarget = true
): { success: boolean; roll: number; dc: number; goddessMod: number } {
	const targetProf = getProficiencyBonus(targetEscapeLevel);
	const binderProf = getProficiencyBonus(binderBondageLevel);
	const affinity = getRestraintGoddessAffinity(restraint);
	const mindset = getMindsetModifiers();

	// Goddess material modifier: positive favors player (whether slipping free or binding enemies)
	const targetGoddessBonus = isPlayerTarget ? affinity.dndMod : 0;
	const binderGoddessBonus = !isPlayerTarget ? affinity.dndMod : (affinity.dndMod < 0 ? Math.abs(affinity.dndMod) : 0);
	const prisonerBonus = isPlayerTarget ? mindset.escapeAdrenalineMod : 0;
	const frustrationBonus = isPlayerTarget ? mindset.desperateStruggleBonus : 0;

	const adv = isSprinting || (isPlayerTarget && affinity.hasAdvantage);
	const disadv = isPlayerTarget && affinity.hasDisadvantage && !isSprinting;

	// Target roll: d20 + Proficiency + Sprint bonus + Goddess/Prisoner/Frustration modifiers
	const sprintBonus = isSprinting ? AnnieConfig.dnd.sprintAdvantageBonus : 0;
	const d20 = rollD20(adv, disadv);
	const targetRoll = d20 + targetProf + sprintBonus + targetGoddessBonus + prisonerBonus + frustrationBonus;

	// Binder retention DC: Base 10 + Binder Proficiency + Progress scaling (0 to +6) + Binder Goddess bonus
	const progressBonus = Math.round(progressRatio * 6);
	const retentionDC = AnnieConfig.dnd.baseRetentionDC + binderProf + progressBonus + binderGoddessBonus;

	return {
		success: targetRoll >= retentionDC,
		roll: targetRoll,
		dc: retentionDC,
		goddessMod: isPlayerTarget ? targetGoddessBonus : binderGoddessBonus
	};
}

/**
 * Contested check when Annie tries to yank or snap a tether/leash free by moving beyond its limit.
 * Incorporates Escape Proficiency, Goddess Affinity, Prisoner Defiance, Sprint surge,
 * and progressive strain bonuses from repeated tugs.
 */
export function checkLeashPull(
	escapeLevel: number,
	leasherPower: number,
	restraintTightness: number,
	isSprinting: boolean,
	pullStreak: number,
	isJailed: boolean,
	leasherDisabled: boolean,
	restraint?: any
): { success: boolean; roll: number; dc: number; goddessMod: number } {
	const cfg = AnnieConfig.prison.leashPull;
	const escapeProf = getProficiencyBonus(escapeLevel);
	const affinity = getRestraintGoddessAffinity(restraint);
	const mindset = getMindsetModifiers();

	const goddessBonus = affinity.dndMod;
	const binderGoddessBonus = affinity.dndMod < 0 ? Math.abs(affinity.dndMod) : 0;
	const prisonerBonus = mindset.escapeAdrenalineMod;
	const frustrationBonus = mindset.desperateStruggleBonus;

	const adv = isSprinting || affinity.hasAdvantage || leasherDisabled;
	const disadv = affinity.hasDisadvantage && !isSprinting && !leasherDisabled;

	const d20 = rollD20(adv, disadv);
	const sprintBonus = isSprinting ? cfg.sprintBonus : 0;
	const tugBonus = Math.min(cfg.maxTugBonus, Math.max(0, pullStreak) * cfg.progressiveTugBonus);
	const totalRoll = d20 + escapeProf + sprintBonus + tugBonus + goddessBonus + prisonerBonus + frustrationBonus;

	const jailMod = isJailed ? cfg.jailDCModifier : 0;
	const disabledMod = leasherDisabled ? cfg.leasherDisabledModifier : 0;
	const tightnessMod = Math.max(0, Math.round(restraintTightness));
	const powerMod = Math.max(0, Math.round(leasherPower));
	const dc = Math.max(
		5,
		cfg.baseDC + powerMod + tightnessMod + jailMod + disabledMod + binderGoddessBonus
	);

	return {
		success: totalRoll >= dc,
		roll: totalRoll,
		dc,
		goddessMod: goddessBonus
	};
}
