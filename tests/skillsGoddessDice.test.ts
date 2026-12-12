import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createMockState, installKDGlobals, RESTRAINT_DEFS } from './helpers/mockKD';

const state = createMockState();
installKDGlobals(state, true);

await import('../src/index');
const { AnnieConfig } = await import('../src/config');
const { getProficiencyBonus, rollD20, checkSprintSlip, checkLeashPull, calculateSynergyTransfer } = await import('../src/dice');
const { getMindsetModifiers, getRestraintGoddessAffinity, getDivineModifierBreakdown } = await import('../src/goddess');
const { awardBondageXP, awardEscapeXP, getAnnieSkills, getMaterialMasteryTier, getTopMaterialMasteries } = await import('../src/skills');
const { calculateStageTurns, getVulnerabilityScore, isEnemyWoundedOrVulnerableTieable } = await import('../src/vulnerability');
const { injectAnnieTrainingProgress } = await import('../src/uiProgression');
const { registerModConfig, applyModConfigSettings } = await import('../src/modConfig');

const g = globalThis as any;

describe('Skills, Goddesses, Dice, Vulnerability & Mod Config', () => {
	beforeEach(() => {
		installKDGlobals(state, false);
	});

	it('computes d20 rolls, proficiency, sprint-slip, leash-pull, and cross-training', () => {
		assert.equal(getProficiencyBonus(1), 2);
		assert.equal(getProficiencyBonus(5), 4);
		assert.equal(getProficiencyBonus(9), 6);

		g.KDRandom = () => 0.99;
		assert.equal(rollD20(), 20);
		assert.equal(checkSprintSlip(5, 1, 0, false, RESTRAINT_DEFS.SturdyRope, true).success, true);
		assert.equal(checkLeashPull(5, 1, 0, false, 2, false, false, RESTRAINT_DEFS.SturdyRope).success, true);

		const ct = calculateSynergyTransfer(100, 0);
		assert.ok(ct.transferXP > 0 && ct.percent > 0, 'Nat 20 should trigger cross-training XP');
	});

	it('computes Goddess mindsets (Passion, Frustration, Ghost, Prisoner), material affinities, and skill XP/levels', () => {
		g.KinkyDungeonGoddessRep = { Rope: 40, Passion: 40, Frustration: 35, Ghost: 30, Prisoner: -20 };
		const mindset = getMindsetModifiers();
		assert.equal(mindset.passionMod, 3);
		assert.equal(mindset.frustrationMod, 3);
		assert.equal(mindset.selfBondageXpMult, 1.25);
		assert.equal(mindset.desperateStruggleBonus, 3);

		const affinity = getRestraintGoddessAffinity(RESTRAINT_DEFS.SturdyRope);
		assert.ok(affinity.dndMod > 0 && affinity.hasAdvantage, 'High Rope rep should grant Rope affinity bonus & advantage');

		awardBondageXP(1000, true, false, RESTRAINT_DEFS.SturdyRope);
		awardEscapeXP(500, false, false, RESTRAINT_DEFS.SturdyRope);
		const skills = getAnnieSkills();
		assert.equal(skills.selfBondageXP, 1250, 'Passion +25% boosts selfBondageXP');
		assert.ok(skills.selfBondageLevel >= 4);
		assert.ok(skills.escapeLevel >= 2);
		assert.ok(getMaterialMasteryTier(RESTRAINT_DEFS.SturdyRope) >= 1);
		assert.equal(getTopMaterialMasteries(2)[0]?.domain, 'Rope');

		const breakdown = getDivineModifierBreakdown();
		assert.ok(breakdown.bondageTags.some(t => t.key === 'AnnieMindset_Passion'));
		assert.ok(breakdown.escapeTags.some(t => t.key === 'AnnieMindset_Frustration'));

		const progData = { trainings: [] as any[] };
		injectAnnieTrainingProgress(progData);
		assert.ok(progData.trainings.length >= 2);
		assert.ok(progData.trainings[0].drawData.effectString.includes('Self-Tie Lv.'));
	});

	it('calculates vulnerability scores, bound self-bondage turns, and wounded <=50% HP tieability', () => {
		g.KinkyDungeonIsHandsBound = () => true;
		g.KinkyDungeonIsArmsBound = () => true;
		const lv1Turns = calculateStageTurns('apply', 'medium', 0, 1, 'SturdyRope', true, true);
		assert.equal(lv1Turns, 4);

		g.KinkyDungeonStatStamina = 1;
		g.KinkyDungeonStatDistraction = 9;
		assert.ok(getVulnerabilityScore(g.KinkyDungeonPlayerEntity) > 0);

		const healthy = { id: 1, hp: 8, Enemy: { maxhp: 10 } };
		const wounded = { id: 2, hp: 5, Enemy: { maxhp: 10 } };
		assert.equal(isEnemyWoundedOrVulnerableTieable(healthy), false);
		assert.equal(isEnemyWoundedOrVulnerableTieable(wounded), true);
	});

	it('registers AnnieMods in KDModConfigs and syncs KDModSettings live', () => {
		registerModConfig();
		assert.ok(Array.isArray(g.KDModConfigs.AnnieMods) && g.KDModConfigs.AnnieMods.length > 0);
		g.KDModSettings.AnnieMods = {
			annieProgressiveLivingRestraints: false,
			annieHotkeysEnabled: false
		};
		applyModConfigSettings();
		assert.equal(AnnieConfig.features.progressiveLivingRestraints, false);
		assert.equal(AnnieConfig.ui.hotkeysEnabled, false);
		// Restore defaults
		g.KDModSettings.AnnieMods = { annieProgressiveLivingRestraints: true, annieHotkeysEnabled: true };
		applyModConfigSettings();
		assert.equal(AnnieConfig.features.progressiveLivingRestraints, true);
		assert.equal(AnnieConfig.ui.hotkeysEnabled, true);
	});
});
