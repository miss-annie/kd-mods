/**
 * KDAnnieMods - Progress Display UI Engine
 * Renders Bondage and Escape skill progression aligned with Heels, Corset, and Gag training
 */

import { AnnieConfig } from './config';
import { getProficiencyBonus } from './dice';
import { getAnnieSkills, getSelfBondageDeftnessReduction, getTopMaterialMasteries } from './skills';
import { getDivineModifierBreakdown, getMindsetModifiers, PRIMARY_MATERIAL_GODDESSES } from './goddess';

export interface SkillProgressDetails {
	level: number;
	currentLevelXP: number;
	neededLevelXP: number;
	progressRatio: number;
	totalXP: number;
	proficiencyBonus: number;
	isMaxLevel: boolean;
}

/**
 * Calculates current level progress and XP thresholds
 */
export function getSkillProgressDetails(totalXP: number, level: number): SkillProgressDetails {
	const thresholds = AnnieConfig.xp.levelThresholds;
	const maxLevel = thresholds.length;
	const currentLevel = Math.min(Math.max(1, level), maxLevel);
	const pb = getProficiencyBonus(currentLevel);

	if (currentLevel >= maxLevel) {
		const maxThreshold = thresholds[maxLevel - 1];
		return {
			level: maxLevel,
			currentLevelXP: maxThreshold,
			neededLevelXP: maxThreshold,
			progressRatio: 1.0,
			totalXP,
			proficiencyBonus: pb,
			isMaxLevel: true
		};
	}

	const curBase = thresholds[currentLevel - 1];
	const nextBase = thresholds[currentLevel];
	const needed = Math.max(1, nextBase - curBase);
	const curProgress = Math.max(0, Math.min(needed, totalXP - curBase));
	const ratio = Math.max(0, Math.min(1.0, curProgress / needed));

	return {
		level: currentLevel,
		currentLevelXP: curProgress,
		neededLevelXP: needed,
		progressRatio: ratio,
		totalXP,
		proficiencyBonus: pb,
		isMaxLevel: false
	};
}

/**
 * Text key definitions for translation and progress display
 */
const PROGRESSION_TEXTS: Record<string, string> = {
	KDProgressItem_TrainingBondage: 'Bondage Mastery',
	KDProgressItem_TrainingEscape: 'Escape Mastery',
	KDProgress_Training_Bondage:
		'Your fingers learn the delicious, unforgiving craft of bondage. You know exactly how to pull straps until leather groans against yielding flesh, how to wind cords so taut that every struggle turns into a breathless whimper, and the dark satisfaction of clicking a cold padlock shut. Every restraint you fasten becomes a tight, inescapable tribute to helpless surrender.',
	KDProgress_Training_Escape:
		'Being bound only feeds your wicked defiance. You learn the intimate pulse of tight leather and biting rope against your sensitive skin, instinctively reading the subtle give in every bind. Arching your back and wriggling with supple, patient contortion, your nimble fingers tease at buckles and coax lock tumblers open—stealing your sweet freedom right when they think you belong to them.',
	KDEffTraining_Bondage: 'Dominance Bonus',
	KDEffTraining_Escape: 'Subversion Bonus',
	KDTrainingLevelBondage:
		'Bondage Mastery Lv.LVL [AMNT / LMT XP] (+EFF PB). The dark thrill of cinching straps until they gasp.',
	KDTrainingLevelEscape:
		'Escape Mastery Lv.LVL [AMNT / LMT XP] (+EFF PB). The breathless pleasure of slipping free from tight coils.',

	// Goddess & Mindset Progress Tags (rendered inside KD's Recent Modifiers box)
	KDProgressTag_AnnieGoddess_Rope: 'Goddess of Rope',
	KDProgressTag_AnnieGoddess_Leather: 'Goddess of Leather',
	KDProgressTag_AnnieGoddess_Metal: 'Goddess of Metal',
	KDProgressTag_AnnieGoddess_Latex: 'Goddess of Latex',
	KDProgressTag_AnnieMindset_Ghost: 'Submission (Ghost)',
	KDProgressTag_AnnieMindset_Passion: 'Passion (Self-Craft)',
	KDProgressTag_AnnieMindset_Prisoner: 'Defiance (Prisoner)',
	KDProgressTag_AnnieMindset_Frustration: 'Frustration (Desperation)',
	KDProgressTag_AnnieDivineNeutral: 'Divine Favor',

	KDProgressTagDesc_AnnieGoddessBindFavor_Thankful: 'Thankful — Obedient knots & snug straps',
	KDProgressTagDesc_AnnieGoddessBindFavor_Pleased: 'Pleased — Swift ties & breathless cinches',
	KDProgressTagDesc_AnnieGoddessBindFavor_Blessed: 'Blessed — Unyielding divine bindings',
	KDProgressTagDesc_AnnieGoddessBindWrath_Angered: 'Angered — Resistant materials',
	KDProgressTagDesc_AnnieGoddessBindWrath_Enraged: 'Enraged — Clumsy knots & stiff locks',
	KDProgressTagDesc_AnnieGoddessBindWrath_Cursed: 'Cursed — The Goddess mocks your grip',

	KDProgressTagDesc_AnnieGoddessEscFavor_Thankful: 'Thankful — Yielding give in her bindings',
	KDProgressTagDesc_AnnieGoddessEscFavor_Pleased: 'Pleased — Supple escape advantage',
	KDProgressTagDesc_AnnieGoddessEscFavor_Blessed: 'Blessed — Her restraints part like silk',
	KDProgressTagDesc_AnnieGoddessEscWrath_Angered: 'Angered — Tightening spite against you',
	KDProgressTagDesc_AnnieGoddessEscWrath_Enraged: 'Enraged — Biting ties & jammed locks',
	KDProgressTagDesc_AnnieGoddessEscWrath_Cursed: 'Cursed — Ruthless divine captivity',

	KDProgressTagDesc_AnnieMindsetDesc_Ghost: 'Serene Surrender — Boosts synergy & calms arousal',
	KDProgressTagDesc_AnnieMindsetDesc_Passion: 'Self-Artistry — Boosts Self-Bondage mastery XP',
	KDProgressTagDesc_AnnieMindsetDesc_Prisoner: 'Defiant Adrenaline — Fierce escapes under strain',
	KDProgressTagDesc_AnnieMindsetDesc_Frustration: 'Desperate Struggle — Stronger tugs & frantic escapes',
	KDProgressTagDesc_AnnieDivineNeutralDesc: 'Balanced — Pray at shrines to earn favor'
};

const REGISTERED_TEXTS: Record<string, string> = {};

/**
 * Registers custom localization keys into KD text stores + TextGet fallback wrapper.
 */
export function registerModTexts(entries: Record<string, string>): void {
	Object.assign(REGISTERED_TEXTS, entries);

	if (typeof addTextKeyCareful === 'function') {
		for (const [key, text] of Object.entries(entries)) {
			addTextKeyCareful(key, text);
		}
	} else if (typeof addTextKey === 'function') {
		for (const [key, text] of Object.entries(entries)) {
			addTextKey(key, text);
		}
	}

	if (typeof TextGet === 'function' && !(TextGet as any)._kdAnnieWrapped) {
		const originalTextGet = TextGet;
		const wrapped = function(key: string, params?: any): string {
			if (REGISTERED_TEXTS[key]) {
				let result = REGISTERED_TEXTS[key];
				if (params && typeof params === 'object') {
					for (const p of Object.keys(params)) {
						result = result.replace(new RegExp(`\\$\\{${p}\\}`, 'g'), params[p]);
					}
				}
				return result;
			}
			return originalTextGet.apply(this, arguments as any);
		};
		(wrapped as any)._kdAnnieWrapped = true;
		TextGet = wrapped;
	}
}

/**
 * Registers text keys into Kinky Dungeon's localization system
 */
export function registerProgressionTexts(): void {
	registerModTexts(PROGRESSION_TEXTS);
}

/**
 * Synchronizes KDGameData.Training with Annie's skills data
 */
export function syncTrainingData(): void {
	if (typeof KDGameData === 'undefined') return;
	if (!KDGameData.Training) KDGameData.Training = {};

	const skills = getAnnieSkills();
	const bondage = getSkillProgressDetails(skills.bondageXP, skills.bondageLevel);
	const escape = getSkillProgressDetails(skills.escapeXP, skills.escapeLevel);

	KDGameData.Training.Bondage = {
		training_stage: bondage.level,
		training_points: bondage.progressRatio,
		turns_trained: 1,
		turns_skipped: 0,
		turns_total: 1,
		best_ratio: bondage.progressRatio
	};

	KDGameData.Training.Escape = {
		training_stage: escape.level,
		training_points: escape.progressRatio,
		turns_trained: 1,
		turns_skipped: 0,
		turns_total: 1,
		best_ratio: escape.progressRatio
	};
}

/**
 * Syncs Goddess & Mindset modifier rows into KDGameData.RecentProgress for the Progress Sheet
 */
function syncDivineRecentProgress(bondageTags: any[], escapeTags: any[]): void {
	if (typeof KDGameData === 'undefined') return;
	if (!KDGameData.RecentProgress) KDGameData.RecentProgress = {};

	KDGameData.RecentProgress.Training_Bondage = {
		currentFloorList: bondageTags,
		lastFloorList: [],
		currentLevelList: [],
		lastLevelList: []
	};

	KDGameData.RecentProgress.Training_Escape = {
		currentFloorList: escapeTags,
		lastFloorList: [],
		currentLevelList: [],
		lastLevelList: []
	};
}

/**
 * Injects Bondage and Escape progress items into KDEnumerateProgressItems
 */
export function injectAnnieTrainingProgress(data: any): void {
	if (!data || !Array.isArray(data.trainings)) return;

	// Check if already injected in this enumeration run (idempotent guard)
	if (data.trainings.some((t: any) => t.name === 'TrainingBondage')) return;

	const skills = getAnnieSkills();
	const bondage = getSkillProgressDetails(skills.bondageXP, skills.bondageLevel);
	const escape = getSkillProgressDetails(skills.escapeXP, skills.escapeLevel);
	const divine = getDivineModifierBreakdown();
	const mindset = getMindsetModifiers();
	const selfDeftness = getSelfBondageDeftnessReduction();
	const topMaterials = getTopMaterialMasteries(3);
	const materialLabel = topMaterials.length > 0
		? topMaterials.map((m) => `${m.domain} T${m.tier}`).join(', ')
		: 'None yet';

	// Keep Recent Modifiers table fresh with active Goddess & Mindset stats
	syncDivineRecentProgress(divine.bondageTags, divine.escapeTags);

	const whiteColor = typeof KDBaseWhite !== 'undefined' ? KDBaseWhite : '#ffffff';
	const grealColor = typeof KDBaseGreal !== 'undefined' ? KDBaseGreal : '#22cc88';
	const synergyNote = mindset.synergyBonusMod > 0
		? `+${Math.round(AnnieConfig.xp.synergyMaxPercent * 100)}% Synergy (Ghost +${mindset.synergyBonusMod} Roll)`
		: `+${Math.round(AnnieConfig.xp.synergyMaxPercent * 100)}% Kinky Synergy`;

	// 1. Bondage Mastery Progress Item
	data.trainings.push({
		name: 'TrainingBondage',
		progress: bondage.progressRatio,
		progressghost: bondage.progressRatio,
		color: '#ffaa00',
		bordercolor: '#ffaa00',
		textColor: whiteColor,
		failcolor: grealColor,
		level: bondage.level,
		priority: -9,
		drawType: 'Training',
		drawData: {
			type: 'Training',
			name: 'Bondage',
			progressString: bondage.isMaxLevel
				? `MAX LEVEL (Total: ${bondage.totalXP} XP)`
				: `${bondage.currentLevelXP} / ${bondage.neededLevelXP} XP (Total: ${bondage.totalXP})`,
			effectString: `+${bondage.proficiencyBonus} Dominance (+${bondage.proficiencyBonus * 5}% DC) | Self-Tie Lv.${skills.selfBondageLevel || 1}`,
			bonusprogress: `${synergyNote} | Crafts: ${materialLabel}`,
			failpercentage: `Self-Restraint: ${Math.round(AnnieConfig.xp.selfBondageBondageMult * 100)}% Yield (-${selfDeftness} Bound Penalty)`
		}
	});

	// 2. Escape Mastery Progress Item
	data.trainings.push({
		name: 'TrainingEscape',
		progress: escape.progressRatio,
		progressghost: escape.progressRatio,
		color: '#55ffff',
		bordercolor: '#55ffff',
		textColor: whiteColor,
		failcolor: grealColor,
		level: escape.level,
		priority: -9,
		drawType: 'Training',
		drawData: {
			type: 'Training',
			name: 'Escape',
			progressString: escape.isMaxLevel
				? `MAX LEVEL (Total: ${escape.totalXP} XP)`
				: `${escape.currentLevelXP} / ${escape.neededLevelXP} XP (Total: ${escape.totalXP})`,
			effectString: `+${escape.proficiencyBonus} Subversion (+${escape.proficiencyBonus * 5}% DC)`,
			bonusprogress: synergyNote,
			failpercentage: `Self-Restraint: ${Math.round(AnnieConfig.xp.selfBondageEscapeMult * 100)}% Yield`
		}
	});
}

/**
 * Injects training badges into HUD statsDraw map
 */
export function injectAnnieBuffIcons(stats: Record<string, any>): void {
	if (!stats) return;

	const skills = getAnnieSkills();
	const bondage = getSkillProgressDetails(skills.bondageXP, skills.bondageLevel);
	const escape = getSkillProgressDetails(skills.escapeXP, skills.escapeLevel);
	const divine = getDivineModifierBreakdown();
	const selfDeftness = getSelfBondageDeftnessReduction();
	const topMaterials = getTopMaterialMasteries(2);
	const materialNote = topMaterials.length > 0
		? ` | Crafts: ${topMaterials.map((m) => `${m.domain} T${m.tier}`).join(', ')}`
		: '';

	// Bondage Mastery HUD badge
	stats['trainingBondage'] = {
		text: `Bondage Mastery Lv.${bondage.level} [${bondage.currentLevelXP}/${bondage.neededLevelXP} XP] (+${bondage.proficiencyBonus} Dominance | Self-Tie Lv.${skills.selfBondageLevel || 1}, -${selfDeftness} Bound Penalty${materialNote} | ${divine.bondageSummary}). Taut cinches and breathless surrender.`,
		category: 'training',
		icon: 'restraintblock',
		color: '#ffaa00',
		bgcolor: '#333333',
		priority: 14,
		count: `${bondage.level}`,
		countcolor: '#ffaa00',
		buffData: { training: 'Bondage' },
		click: 'Training'
	};

	// Escape Mastery HUD badge
	stats['trainingEscape'] = {
		text: `Escape Mastery Lv.${escape.level} [${escape.currentLevelXP}/${escape.neededLevelXP} XP] (+${escape.proficiencyBonus} Subversion | ${divine.escapeSummary}). Sensual wriggling and wicked escapes.`,
		category: 'training',
		icon: 'boundHands',
		color: '#55ffff',
		bgcolor: '#333333',
		priority: 14,
		count: `${escape.level}`,
		countcolor: '#55ffff',
		buffData: { training: 'Escape' },
		click: 'Training'
	};
}

/**
 * Registers progression UI hooks and event handlers
 */
export function registerProgressionUI(): void {
	registerProgressionTexts();
	syncTrainingData();

	// Register generic event listeners via KDEventMapGeneric
	if (typeof KDEventMapGeneric !== 'undefined') {
		if (!KDEventMapGeneric.enumerateProgressAfter) {
			KDEventMapGeneric.enumerateProgressAfter = {};
		}
		KDEventMapGeneric.enumerateProgressAfter.KDAnnieProgression = (_e: string, data: any) => {
			injectAnnieTrainingProgress(data);
		};

		if (!KDEventMapGeneric.drawBuffIcons) {
			KDEventMapGeneric.drawBuffIcons = {};
		}
		KDEventMapGeneric.drawBuffIcons.KDAnnieProgression = (_e: string, data: any) => {
			injectAnnieBuffIcons(data?.stats);
		};
	}

	// Wrap KDEnumerateTrainingProgress as secondary hook safeguard
	if (typeof KDEnumerateTrainingProgress === 'function' && !(KDEnumerateTrainingProgress as any)._kdAnnieWrapped) {
		const originalKDEnumerateTrainingProgress = KDEnumerateTrainingProgress;
		const wrapped = function(data: any): void {
			originalKDEnumerateTrainingProgress.apply(this, arguments as any);
			injectAnnieTrainingProgress(data);
		};
		(wrapped as any)._kdAnnieWrapped = true;
		KDEnumerateTrainingProgress = wrapped;
	}

	// Register into KDTrainingTypeProperties if available
	if (typeof KDTrainingTypeProperties !== 'undefined') {
		KDTrainingTypeProperties.Bondage = {
			color: '#ffaa00',
			showBuff: true,
			prereq: () => true,
			effectVal: () => `+${getProficiencyBonus(getAnnieSkills().bondageLevel)} PB`,
			calc_xpnext: () => 0,
			calc_xpmax: () => {
				const s = getAnnieSkills();
				return getSkillProgressDetails(s.bondageXP, s.bondageLevel).neededLevelXP;
			}
		};

		KDTrainingTypeProperties.Escape = {
			color: '#55ffff',
			showBuff: true,
			prereq: () => true,
			effectVal: () => `+${getProficiencyBonus(getAnnieSkills().escapeLevel)} PB`,
			calc_xpnext: () => 0,
			calc_xpmax: () => {
				const s = getAnnieSkills();
				return getSkillProgressDetails(s.escapeXP, s.escapeLevel).neededLevelXP;
			}
		};
	}

	console.log('[KDAnnieMods] Progression UI registered (Progress Screen, HUD Badges, & Divine Modifiers).');
}
