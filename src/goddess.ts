/**
 * KDAnnieMods - Goddess Affinities & Mindset Reputation Integration
 * Connects Kinky Dungeon's Goddess Reputations (Rope, Leather, Metal, Latex, etc.)
 * and Mindset Stats (Ghost / Submission, Prisoner / Defiance) to Bondage & Escape.
 */

import { GoddessAffinityResult, GoddessDomain, MindsetModifiers, RepTier } from './types';

export const GODDESS_DOMAINS: readonly GoddessDomain[] = [
	'Rope',
	'Leather',
	'Metal',
	'Latex',
	'Conjure',
	'Elements',
	'Illusion',
	'Will'
];

export const PRIMARY_MATERIAL_GODDESSES: readonly GoddessDomain[] = [
	'Rope',
	'Leather',
	'Metal',
	'Latex'
];

const DOMAIN_LOOKUP: Record<string, GoddessDomain> = {
	rope: 'Rope',
	leather: 'Leather',
	metal: 'Metal',
	latex: 'Latex',
	conjure: 'Conjure',
	elements: 'Elements',
	illusion: 'Illusion',
	will: 'Will'
};

/**
 * Safely reads a reputation value from KinkyDungeonGoddessRep
 */
export function getGoddessRep(key: string, fallback = 0): number {
	if (typeof KinkyDungeonGoddessRep !== 'undefined' && KinkyDungeonGoddessRep && typeof KinkyDungeonGoddessRep[key] === 'number') {
		return KinkyDungeonGoddessRep[key];
	}
	return fallback;
}

/**
 * Maps a raw Goddess reputation (-50 to +50) to Kinky Dungeon's tier name
 */
export function getRepTier(rep: number): RepTier {
	if (rep >= 45) return 'Blessed';
	if (rep >= 35) return 'Pleased';
	if (rep >= 15) return 'Thankful';
	if (rep < -45) return 'Cursed';
	if (rep < -31) return 'Enraged';
	if (rep < -19) return 'Angered';
	return 'Neutral';
}

/**
 * Maps a Goddess reputation (-50 to +50) to a D&D 5e-style modifier (-3 to +3)
 */
export function getRepDndModifier(rep: number): number {
	if (rep >= 45) return 3;
	if (rep >= 35) return 2;
	if (rep >= 15) return 1;
	if (rep < -45) return -3;
	if (rep < -31) return -2;
	if (rep < -19) return -1;
	return 0;
}

/**
 * Maps a Mindset stat (Ghost/Prisoner, which initialize at -50) to a positive tier modifier (0 to +3)
 */
export function getMindsetTierMod(rep: number): number {
	if (rep >= 35) return 3;
	if (rep >= 15) return 2;
	if (rep >= 0) return 1;
	return 0;
}

/**
 * Extracts matching Goddess domains from a restraint item, definition, or type string
 */
export function extractRestraintDomains(restraintOrType: any): GoddessDomain[] {
	if (!restraintOrType) return [];

	const matched = new Set<GoddessDomain>();

	if (typeof restraintOrType === 'string') {
		const direct = DOMAIN_LOOKUP[restraintOrType.toLowerCase()];
		if (direct) {
			matched.add(direct);
			return Array.from(matched);
		}
		if (typeof KinkyDungeonGetRestraintByName === 'function') {
			const resolved = KinkyDungeonGetRestraintByName(restraintOrType);
			if (resolved) {
				restraintOrType = resolved;
			} else if (typeof KDRestraintsByName !== 'undefined' && KDRestraintsByName[restraintOrType]) {
				restraintOrType = KDRestraintsByName[restraintOrType];
			} else {
				return [];
			}
		} else if (typeof KDRestraintsByName !== 'undefined' && KDRestraintsByName[restraintOrType]) {
			restraintOrType = KDRestraintsByName[restraintOrType];
		} else {
			return [];
		}
	}

	const def = typeof KDRestraint === 'function' ? (KDRestraint(restraintOrType) || restraintOrType) : restraintOrType;
	const shrines: unknown = def?.shrine || restraintOrType?.shrine;

	if (Array.isArray(shrines)) {
		for (const s of shrines) {
			if (typeof s === 'string') {
				const domain = DOMAIN_LOOKUP[s.toLowerCase()];
				if (domain) matched.add(domain);
			}
		}
	}

	return Array.from(matched);
}

/**
 * Calculates composite Goddess affinity for a restraint or material domain
 */
export function getRestraintGoddessAffinity(restraintOrType: any): GoddessAffinityResult {
	const domains = extractRestraintDomains(restraintOrType);
	if (domains.length === 0) {
		return {
			domains: [],
			averageRep: 0,
			tier: 'Neutral',
			dndMod: 0,
			hasAdvantage: false,
			hasDisadvantage: false,
			channelTurnShift: 0
		};
	}

	let sum = 0;
	for (const domain of domains) {
		sum += getGoddessRep(domain, 0);
	}
	const averageRep = sum / domains.length;
	const tier = getRepTier(averageRep);
	const dndMod = getRepDndModifier(averageRep);

	// Channel turn shift for favored (+1 or faster -1) vs wrathful
	let channelTurnShift = 0;
	if (averageRep >= 35) channelTurnShift = -1;
	else if (averageRep < -31) channelTurnShift = 1;

	return {
		domains,
		averageRep,
		tier,
		dndMod,
		hasAdvantage: averageRep >= 35,
		hasDisadvantage: averageRep < -31,
		channelTurnShift
	};
}

/**
 * Reads Ghost (Submission), Prisoner (Defiance), Passion, and Frustration mindset bonuses
 */
export function getMindsetModifiers(): MindsetModifiers {
	const ghostRep = getGoddessRep('Ghost', -50);
	const prisonerRep = getGoddessRep('Prisoner', -50);
	const passionRep = getGoddessRep('Passion', -50);
	const frustrationRep = getGoddessRep('Frustration', -50);

	const ghostMod = getMindsetTierMod(ghostRep);
	const prisonerMod = getMindsetTierMod(prisonerRep);
	const passionMod = getMindsetTierMod(passionRep);
	const frustrationMod = getMindsetTierMod(frustrationRep);
	const passionXpTable = [1, 1.08, 1.16, 1.25];

	return {
		ghostRep,
		ghostMod,
		prisonerRep,
		prisonerMod,
		passionRep,
		passionMod,
		frustrationRep,
		frustrationMod,
		synergyBonusMod: ghostMod * 2,           // Up to +6 on d20 synergy transfer roll
		arousalDampening: ghostMod * 0.15,       // Up to 45% reduction in arousal vulnerability
		escapeAdrenalineMod: prisonerMod,        // Up to +3 on slip/struggle when strained
		evasionXpMult: 1 + prisonerMod * 0.10,   // Up to +30% Escape XP
		bondageXpMult: 1 + ghostMod * 0.05,      // Up to +15% Bondage XP from intimate surrender
		selfBondageXpMult: passionXpTable[passionMod] ?? 1, // Up to +25% Self-Bondage XP
		desperateStruggleBonus: frustrationMod   // Up to +3 on struggle/slip/pull
	};
}

export interface KDProgressTag {
	key: string;
	keyparams?: Record<string, string>;
	descparams?: Record<string, string>;
	tag: string;
	desc: string;
	value: number;
}

/**
 * Generates short HUD summary and Progress Sheet modifier tags for Goddesses & Mindsets
 */
export function getDivineModifierBreakdown(): {
	bondageSummary: string;
	escapeSummary: string;
	bondageTags: KDProgressTag[];
	escapeTags: KDProgressTag[];
} {
	const mindset = getMindsetModifiers();
	const bondageTags: KDProgressTag[] = [];
	const escapeTags: KDProgressTag[] = [];
	const activeGoddessParts: string[] = [];

	for (const domain of PRIMARY_MATERIAL_GODDESSES) {
		const rep = getGoddessRep(domain, 0);
		const mod = getRepDndModifier(rep);
		const tier = getRepTier(rep);

		if (mod !== 0) {
			activeGoddessParts.push(`${domain} ${mod > 0 ? '+' : ''}${mod}`);
		}

		// Always list primary material goddesses when non-neutral, or all 4 cleanly
		if (mod !== 0) {
			bondageTags.push({
				key: `AnnieGoddess_${domain}`,
				tag: `annie_goddess_${domain}`,
				desc: mod > 0 ? `AnnieGoddessBindFavor_${tier}` : `AnnieGoddessBindWrath_${tier}`,
				value: mod
			});
			escapeTags.push({
				key: `AnnieGoddess_${domain}`,
				tag: `annie_goddess_${domain}`,
				desc: mod > 0 ? `AnnieGoddessEscFavor_${tier}` : `AnnieGoddessEscWrath_${tier}`,
				value: mod
			});
		}
	}

	// Mindset tags
	if (mindset.ghostMod > 0) {
		bondageTags.push({
			key: 'AnnieMindset_Ghost',
			tag: 'annie_mindset_ghost',
			desc: 'AnnieMindsetDesc_Ghost',
			value: mindset.ghostMod
		});
	}

	if (mindset.passionMod > 0) {
		bondageTags.push({
			key: 'AnnieMindset_Passion',
			tag: 'annie_mindset_passion',
			desc: 'AnnieMindsetDesc_Passion',
			value: mindset.passionMod
		});
	}

	if (mindset.prisonerMod > 0) {
		escapeTags.push({
			key: 'AnnieMindset_Prisoner',
			tag: 'annie_mindset_prisoner',
			desc: 'AnnieMindsetDesc_Prisoner',
			value: mindset.prisonerMod
		});
	}

	if (mindset.frustrationMod > 0) {
		escapeTags.push({
			key: 'AnnieMindset_Frustration',
			tag: 'annie_mindset_frustration',
			desc: 'AnnieMindsetDesc_Frustration',
			value: mindset.frustrationMod
		});
	}

	// Fallback neutral tag if all goddesses & mindsets are currently neutral
	if (bondageTags.length === 0) {
		bondageTags.push({
			key: 'AnnieDivineNeutral',
			tag: 'annie_divine_neutral',
			desc: 'AnnieDivineNeutralDesc',
			value: 0
		});
	}
	if (escapeTags.length === 0) {
		escapeTags.push({
			key: 'AnnieDivineNeutral',
			tag: 'annie_divine_neutral',
			desc: 'AnnieDivineNeutralDesc',
			value: 0
		});
	}

	const bondageParts = [...activeGoddessParts];
	if (mindset.ghostMod > 0) bondageParts.push(`Ghost +${mindset.ghostMod}`);
	if (mindset.passionMod > 0) bondageParts.push(`Passion +${mindset.passionMod}`);

	const escapeParts = [...activeGoddessParts];
	if (mindset.prisonerMod > 0) escapeParts.push(`Prisoner +${mindset.prisonerMod}`);
	if (mindset.frustrationMod > 0) escapeParts.push(`Frustration +${mindset.frustrationMod}`);

	return {
		bondageSummary: bondageParts.length > 0 ? bondageParts.join(', ') : 'Neutral Favor',
		escapeSummary: escapeParts.length > 0 ? escapeParts.join(', ') : 'Neutral Favor',
		bondageTags,
		escapeTags
	};
}
