/**
 * KDAnnieMods - Kinky Dungeon Native Mod Configuration Integration
 */

import { AnnieConfig, logDebug } from './config';
import { registerModTexts } from './uiProgression';

const MOD_TAB = 'AnnieMods';

const MOD_CONFIG_TEXTS: Record<string, string> = {
	KDModButtonAnnieMods: "Mistress Annie's Mods",
	KDModButtonannieProgressivePrisonGuards: '3-Stage Prison Guard Bondage',
	KDModButtonanniePrisonVulnerability: 'Prison Vulnerability Modifiers',
	KDModButtonannieLeashPullEscape: 'Tether / Leash Pull Escapes',
	KDModButtonannieParoleStealthSlip: 'Parole Stealth Slip',
	KDModButtonannieInterruptibleBondage: 'Interruptible Player Bondage',
	KDModButtonannieEnemyCounterplay: 'Enemy CC & Hit Counterplay',
	KDModButtonannieAttemptDecay: 'Decay Stalled Enemy Attempts',
	KDModButtonannieWoundedEnemyBondage: 'Wounded Enemy Tying (<=50% HP)',
	KDModButtonannieRightClickBindAttacks: 'Right-Click Binding Attacks Menu',
	KDModButtonannieReturnBindingsOnKill: 'Return Bindings as Loot on Kill',
	KDModButtonannieProgressiveLivingRestraints: 'Progressive Living Restraints',
	KDModButtonannieAutoBondageDefault: 'Auto-Bondage Default ON',
	KDModButtonannieHotkeysEnabled: 'HUD Bondage Hotkeys (Y / U / Del / ;)',
	KDModButtonannieLeashPullBaseDC: 'Leash Pull Base DC',
	KDModButtonannieVictimEscapeBaseDC: 'NPC Victim Escape Base DC'
};

interface ConfigEntryDef {
	type: 'boolean' | 'range';
	refvar: string;
	name?: string;
	default: boolean | number;
	rangelow?: number;
	rangehigh?: number;
	stepcount?: number;
	apply: (val: any) => void;
}

const CONFIG_SCHEMA: ConfigEntryDef[] = [
	{
		type: 'boolean',
		refvar: 'annieProgressivePrisonGuards',
		default: true,
		apply: (v) => { AnnieConfig.features.progressivePrisonGuards = !!v; }
	},
	{
		type: 'boolean',
		refvar: 'anniePrisonVulnerability',
		default: true,
		apply: (v) => { AnnieConfig.features.prisonVulnerability = !!v; }
	},
	{
		type: 'boolean',
		refvar: 'annieLeashPullEscape',
		default: true,
		apply: (v) => { AnnieConfig.features.leashPullEscape = !!v; }
	},
	{
		type: 'boolean',
		refvar: 'annieParoleStealthSlip',
		default: true,
		apply: (v) => { AnnieConfig.features.paroleStealthSlip = !!v; }
	},
	{
		type: 'boolean',
		refvar: 'annieInterruptibleBondage',
		default: true,
		apply: (v) => { AnnieConfig.features.interruptiblePlayerBondage = !!v; }
	},
	{
		type: 'boolean',
		refvar: 'annieEnemyCounterplay',
		default: true,
		apply: (v) => { AnnieConfig.features.enemyCounterplay = !!v; }
	},
	{
		type: 'boolean',
		refvar: 'annieAttemptDecay',
		default: true,
		apply: (v) => { AnnieConfig.features.attemptDecay = !!v; }
	},
	{
		type: 'boolean',
		refvar: 'annieWoundedEnemyBondage',
		default: true,
		apply: (v) => { AnnieConfig.features.woundedEnemyBondage = !!v; }
	},
	{
		type: 'boolean',
		refvar: 'annieRightClickBindAttacks',
		default: true,
		apply: (v) => { AnnieConfig.features.rightClickBindAttacks = !!v; }
	},
	{
		type: 'boolean',
		refvar: 'annieReturnBindingsOnKill',
		default: true,
		apply: (v) => { AnnieConfig.features.returnBindingsOnKill = !!v; }
	},
	{
		type: 'boolean',
		refvar: 'annieProgressiveLivingRestraints',
		default: true,
		apply: (v) => { AnnieConfig.features.progressiveLivingRestraints = !!v; }
	},
	{
		type: 'boolean',
		refvar: 'annieAutoBondageDefault',
		default: false,
		apply: (v) => {
			AnnieConfig.bondage.autoBondageDefault = !!v;
			if (typeof KDGameData !== 'undefined') {
				KDGameData.AnnieAutoBondage = !!v;
			}
		}
	},
	{
		type: 'boolean',
		refvar: 'annieHotkeysEnabled',
		default: true,
		apply: (v) => { AnnieConfig.ui.hotkeysEnabled = !!v; }
	},
	{
		type: 'range',
		name: 'AnnieLeashPullBaseDC',
		refvar: 'annieLeashPullBaseDC',
		rangelow: 6,
		rangehigh: 18,
		stepcount: 1,
		default: 11,
		apply: (v) => {
			const n = Number(v);
			if (!Number.isNaN(n)) AnnieConfig.prison.leashPull.baseDC = n;
		}
	},
	{
		type: 'range',
		name: 'AnnieVictimEscapeBaseDC',
		refvar: 'annieVictimEscapeBaseDC',
		rangelow: 6,
		rangehigh: 18,
		stepcount: 1,
		default: 11,
		apply: (v) => {
			const n = Number(v);
			if (!Number.isNaN(n)) AnnieConfig.bondage.victimEscapeBaseDC = n;
		}
	}
];

function getModSettingsRoot(): Record<string, Record<string, any>> {
	// KD declares KDModSettings with top-level `let` (lexical global, not on globalThis)
	if (typeof KDModSettings !== 'undefined' && KDModSettings && typeof KDModSettings === 'object') {
		return KDModSettings;
	}
	const g = globalThis as any;
	if (!g.KDModSettings || typeof g.KDModSettings !== 'object') {
		g.KDModSettings = {};
	}
	return g.KDModSettings;
}

function getModConfigsRoot(): Record<string, any[]> {
	// KD declares KDModConfigs with top-level `let` (lexical global, not on globalThis)
	if (typeof KDModConfigs !== 'undefined' && KDModConfigs && typeof KDModConfigs === 'object') {
		return KDModConfigs;
	}
	const g = globalThis as any;
	if (!g.KDModConfigs || typeof g.KDModConfigs !== 'object') {
		g.KDModConfigs = {};
	}
	return g.KDModConfigs;
}

/**
 * Syncs stored KDModSettings['AnnieMods'] values back into AnnieConfig (filling defaults if absent).
 */
export function applyModConfigSettings(): void {
	const root = getModSettingsRoot();
	if (!root[MOD_TAB] || typeof root[MOD_TAB] !== 'object') {
		root[MOD_TAB] = {};
	}
	const store = root[MOD_TAB];

	for (const entry of CONFIG_SCHEMA) {
		if (store[entry.refvar] === undefined) {
			store[entry.refvar] = entry.default;
		}
		entry.apply(store[entry.refvar]);
	}
	logDebug('Applied AnnieMods configuration from KDModSettings.');
}

/**
 * Registers AnnieMods in KDModConfigs and listens for settings load & config screen save.
 */
export function registerModConfig(): void {
	registerModTexts(MOD_CONFIG_TEXTS);

	const configs = getModConfigsRoot();
	configs[MOD_TAB] = CONFIG_SCHEMA.map(({ apply: _apply, ...uiProps }) => ({ ...uiProps }));

	applyModConfigSettings();

	if (typeof KDEventMapGeneric !== 'undefined') {
		if (!KDEventMapGeneric.afterModSettingsLoad) KDEventMapGeneric.afterModSettingsLoad = {};
		KDEventMapGeneric.afterModSettingsLoad.KDAnnieMods = () => {
			applyModConfigSettings();
		};

		if (!KDEventMapGeneric.afterModConfig) KDEventMapGeneric.afterModConfig = {};
		KDEventMapGeneric.afterModConfig.KDAnnieMods = () => {
			applyModConfigSettings();
		};
	}
}
