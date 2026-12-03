/**
 * KDAnnieMods - TypeScript Type Definitions
 */

export type RestraintStage = 'apply' | 'tighten' | 'lock' | 'completed';
export type RestraintSize = 'small' | 'medium' | 'large' | 'complex';

export interface AnnieRestraintProvenance {
	appliedBy: string;       // "self" | "player" | `enemy_${id}`
	tightenedBy?: string;
	lockedBy?: string;
	isSelfBondage: boolean;
	dangerLevel: number;
}

export interface BondageChannel {
	channelId: string;
	attackerId: number;        // entity id (-1 for player)
	targetId: number;          // entity id (-1 for player)
	restraintName: string;
	variantName?: string;
	applyVariant?: any;
	stage: RestraintStage;
	stageProgress: number;     // turns invested in current stage
	stageMaxProgress: number;  // turns required to finish current stage
	isSelfBondage: boolean;
	lockType: string;
	faction?: string;
	keep?: boolean;
	source?: 'combat' | 'guard' | 'uniform' | 'self' | 'npc' | 'living';
	livingName?: string;
	sourceCollarName?: string;
	paused: boolean;
	advancedThisTurn?: boolean;
	stalledTurns?: number;
	itemSize: RestraintSize;
	pendingData?: any;
	npcSlot?: string;
	appliedRestraintId?: number;
	victimStruggled?: boolean;
}

export interface AnnieSkillsData {
	bondageXP: number;
	bondageLevel: number;
	escapeXP: number;
	escapeLevel: number;
	selfBondageXP: number;
	selfBondageLevel: number;
	fetishLevels: Record<string, number>;
}

export type GoddessDomain = 'Rope' | 'Leather' | 'Metal' | 'Latex' | 'Conjure' | 'Elements' | 'Illusion' | 'Will';
export type MindsetStat = 'Ghost' | 'Prisoner' | 'Passion' | 'Frustration';
export type RepTier = 'Blessed' | 'Pleased' | 'Thankful' | 'Neutral' | 'Angered' | 'Enraged' | 'Cursed';

export interface GoddessAffinityResult {
	domains: GoddessDomain[];
	averageRep: number;
	tier: RepTier;
	dndMod: number;           // -3 to +3
	hasAdvantage: boolean;    // averageRep >= 35
	hasDisadvantage: boolean; // averageRep < -31
	channelTurnShift: number; // -1 (faster when favored) to +1 (slower when cursed)
}

export interface MindsetModifiers {
	ghostRep: number;
	ghostMod: number;         // 0 to +3
	prisonerRep: number;
	prisonerMod: number;      // 0 to +3
	passionRep: number;
	passionMod: number;       // 0 to +3
	frustrationRep: number;
	frustrationMod: number;   // 0 to +3
	synergyBonusMod: number;  // +0 to +6 on synergy d20 roll
	arousalDampening: number; // 0.0 to 0.45 reduction to arousal vulnerability penalty
	escapeAdrenalineMod: number; // 0 to +3 on escape/slip checks when strained
	evasionXpMult: number;    // 1.0 to 1.30
	bondageXpMult: number;    // 1.0 to 1.15
	selfBondageXpMult: number; // 1.0 to 1.25 from Passion mindset
	desperateStruggleBonus: number; // 0 to +3 from Frustration mindset on struggle/slip/pull
}

// Global declaration augmentation for Kinky Dungeon runtime
declare global {
	var KDGameData: any;
	var KinkyDungeonPlayerEntity: any;
	var KinkyDungeonEntities: any[];
	var KinkyDungeonAllRestraint: () => any[];
	var KinkyDungeonAllRestraintDynamic: () => { item: any; host: any }[];
	var KinkyDungeonGetRestraintItem: (group: string, index?: number) => any;
	var KinkyDungeonGetRestraintByName: (name: string) => any;
	var KinkyDungeonAddRestraintIfWeaker: (...args: any[]) => any;
	var KDAddRestraintForce: (...args: any[]) => any;
	var KinkyDungeonRemoveRestraintSpecific: (...args: any[]) => any;
	var KinkyDungeonLock: (item: any, lock: string, ...args: any[]) => void;
	var KDLockableRestraints: (...args: any[]) => any[];
	var KinkyDungeonPlayerEvasion: (Event?: boolean) => number;
	var KinkyDungeonIsLockable: (restraint: any) => boolean;
	var KinkyDungeonGenerateLock: (guaranteed?: boolean, level?: number, curse?: boolean, force?: string, data?: any) => string;
	var KDRestraint: (item: any) => any;
	var KDRestraintsByName: Record<string, any>;
	var KDDynamicLinkList: (item: any, includeRoot?: boolean) => any[];
	var KDApplyVariants: Record<string, any>;
	var KinkyDungeonSendTextMessage: (priority: number, text: string, color: string, time: number, nosave?: boolean, sound?: boolean, entity?: any, tag?: string) => void;
	var KinkyDungeonSendActionMessage: (priority: number, text: string, color: string, time: number, nosave?: boolean, sound?: boolean, entity?: any, tag?: string) => void;
	var KinkyDungeonAddListener: (event: string, callback: (data: any) => void) => void;
	var TextGet: (key: string, params?: any) => string;
	var KDRandom: () => number;
	var KinkyDungeonStatStamina: number;
	var KinkyDungeonStatStaminaMax: number;
	var KinkyDungeonStatDistraction: number;
	var KinkyDungeonStatDistractionMax: number;
	var KinkyDungeonStatWill: number;
	var KinkyDungeonStatWillMax: number;
	var KinkyDungeonPlayerTags: Map<string, any>;
	var KinkyDungeonFlags: Map<string, number>;
	var KinkyDungeonSetFlag: (flag: string, duration: number) => void;
	var KinkyDungeonStatsChoice: Map<string, any>;
	var KDCalcRestraintBlock: () => number;
	var KDGetRestraintName: (restraint: any) => string;
	var KDGetItemName: (item: any) => string;
	var KDRunBondageResist: any;
	var KDTieUpEnemy: any;
	var KinkyDungeonUpdateTether: any;
	var KDBreakTether: (entity: any, mapData?: any) => any;
	var KinkyDungeonAggroAction: any;
	var KDGuardActions: Record<string, any>;
	var KDDoUniformApply: any;
	var KDPrisonGetGroups: (player: any, jailGroups: any, lockType: string, power: number) => any;
	var KDPopSubstate: (player: any) => string;
	var KDCurrentPrisonState: (player: any) => string;
	var KinkyDungeonGetJailRestraintForGroup: (group: string) => { restraint: any; variant: string };
	var KinkyDungeonJailGuard: () => any;
	var KinkyDungeonCheckLOS: (e1: any, e2: any, dist: number, maxRange: number, walls?: boolean, enemies?: boolean) => boolean;
	var KDUpdateMoveToEntity: (entity: any) => void;
	var KDGetFaction: (entity: any) => string;
	var KDAddFactionForEntity: (entity: any) => string;
	var KDGetItemNameString: (name: string) => string;
	var KDGetEffLevel: () => number;
	var KDGetEffSecurityLevel: (ignore?: any, base?: boolean) => number;
	var KDLookupID: (id: number) => any;
	var KDistChebyshev: (x1: number, y1: number, x2: number, y2: number) => number;
	var KDistEuclidean: (x1: number, y1: number, x2: number, y2: number) => number;
	var KDEventMapGeneric: Record<string, Record<string, (e: string, data: any) => void>>;
	var KDEnumerateTrainingProgress: any;
	var KDTrainingTypes: string[];
	var KDTrainingTypeProperties: Record<string, any>;
	var addTextKey: (key: string, value: string) => void;
	var addTextKeyCareful: (key: string, value: string) => void;
	var HasText: (key: string) => boolean;
	var KDBaseWhite: string;
	var KDBaseGreal: string;
	var KDBaseRed: string;
	var KinkyDungeonGoddessRep: Record<string, number>;
	var KDAnnieConfig: any;
	var KDInputTypes: Record<string, (data: any) => string>;
	var KDDelayedActionUpdate: Record<string, (action: any) => void>;
	var KDDelayedActionCommit: Record<string, (action: any) => void>;
	var KDAddDelayedAction: (action: any) => void;
	var KDDelayedActionPrune: (tags: string[]) => void;
	var KDAutoWaitDelayed: boolean;
	var KinkyDungeonAutoWait: boolean;
	var KinkyDungeonAutoWaitStruggle: boolean;
	var KinkyDungeonTempWait: boolean;
	var KinkyDungeonFastMovePath: any[];
	var KinkyDungeonAdvanceTime: (delta: number, noUpdate?: boolean, noMsgTick?: boolean) => void;
	var KDRest: (name: string) => any;
	var KDCanAddRestraint: (...args: any[]) => boolean;
	var KDDebugLink: any;
	var KinkyDungeonInventoryGetLoose: (name: string) => any;
	var KinkyDungeonInventoryRemove: (item: any) => void;
	var KinkyDungeonInventoryRemoveSafe: (item: any, container?: any) => void;
	var KDInputSetNPCRestraint: (data: any, container?: any, bypass?: boolean) => boolean;
	var KDGetNPCRestraints: (npcId: number) => Record<string, any>;
	var KDSetNPCRestraint: (npcId: number, slot: string, item: any, ...args: any[]) => any[];
	var KinkyDungeonIsDisabled: (entity: any) => boolean;
	var KDHelpless: (entity: any) => boolean;
	var KDWillingBondage: (target: any, player: any) => boolean;
	var KDCanApplyBondageMsg: (target: any, player: any, extraCondition?: any, r?: any, allowSame?: boolean) => boolean;
	var KDCanApplyBondage: (target: any, player: any, extraCondition?: any, r?: any, allowSame?: boolean) => boolean;
	var KDCanEquipItemOnNPC: (restraint: any, npc: number, willing: boolean, lock?: string, curse?: string) => string;
	var KinkyDungeonInventoryAction: any;
	var KDInventoryAction: Record<string, any>;
	var KDRestraintBondageType: (item: any) => string;
	var KDRestraintBondageStatus: (item: any) => any;
	var KDRestraintBondageMult: (item: any, enemy: any) => number;
	var KDApplyBuffToEntity: (entity: any, buff: any, data?: any) => void;
	var KDRestraintReduceAccuracy: any;
	var KDChastity: any;
	var KDToy: any;
	var KDPlugged: any;
	var KDDoublePlugged: any;
	var KDSetCollFlag: (id: number, flag: string, time: number) => void;
	var KDNPCChar: Map<number, any>;
	var KDRefreshCharacter: Map<any, boolean>;
	var KDNearbyEnemies: (x: number, y: number, dist: number) => any[];
	var KDPlayer: () => any;
	var KinkyDungeonDrawState: string;
	var KDGoToScreen: (screen: string) => void;
	var KinkyDungeonDrawInterface: (showControls: boolean) => void;
	var DrawButtonKDEx: (...args: any[]) => boolean;
	var DrawRectKD: (...args: any[]) => void;
	var FillRectKD: (...args: any[]) => void;
	var DrawTextFitKD: (...args: any[]) => void;
	var KinkyDungeonBarTo: (...args: any[]) => void;
	var KDButtonTooltip: (text: string, func?: any, dir?: string) => any;
	var KDBuffClick: Record<string, (buff: any, entity: any, data: any) => void>;
	var KinkyDungeonControlsEnabled: () => boolean;
	var KDUIColor: string;
	var KDUIColorHighlight: string;
	var KDUIAlpha: number;
	var KDUIAlphaHighlight: number;
	var KDTextGray05: string;
	var KDTextGray2: string;
	var KDButtonColor: string;
	var kdcanvas: any;
	var kdpixisprites: any;
	var KinkyDungeonRootDirectory: string;
	var KDSoundEnabled: () => boolean;
	var AudioPlayInstantSoundKD: (src: string) => void;
	var KinkyDungeonPlaySound_SingleFrame: (src: string) => void;
	var KDTargetingSpell: any;
	var KinkyDungeonTargetingSpell: any;
	var KDToggles: any;
	var KDSteps: (val: number, step: number, max?: number) => any;
	var KDDrawMaxStruggle: number;
	var KDModConfigs: Record<string, any[]>;
	var KDModSettings: Record<string, Record<string, any>>;
	var KDButtonsCache: Record<string, any>;
	var KDKeyCheckers: any[];
	var KinkyDungeonKeybindingCurrentKey: string;
	var KinkyDungeonState: string;
	var KDCurrentRestrainingTarget: number;
	var KDGetGlobalEntity: (id: number) => any;
	var KinkyDungeonDrawBondage: (xOffset?: number) => void;
	var KinkyDungeonDrawEnemiesHP: (...args: any[]) => void;
	var KinkyDungeonGridSizeDisplay: number;
	var KinkyDungeonGridWidthDisplay: number;
	var KinkyDungeonGridHeightDisplay: number;
	var KinkyDungeonVisionGet: (x: number, y: number) => number;
	var KDGetContextActions: Record<string, (draw: boolean, mouseX: number, mouseY: number, data?: any) => any>;
	var KDContextMenu: boolean;
	var KinkyDungeonTargetX: number;
	var KinkyDungeonTargetY: number;
	var KinkyDungeonEntityAt: (x: number, y: number, ...args: any[]) => any;
	var KDCanSeeEnemy: (entity: any, ...args: any[]) => boolean;
	var KDAllied: (entity: any) => boolean;
	var KDSendInput: (type: string, data: any, ...args: any[]) => any;
	var KDCancelAutoWait: () => void;
	var KinkyDungeonSpells: any[];
	var KinkyDungeonSpellChoices: number[];
	var KinkyDungeonBindingDamageTypes: string[];
	var KinkyDungeonGetManaCost: (spell: any, ...args: any[]) => number;
	var KinkyDungeonHasMana: (cost: number) => boolean;
	var KDGetSpellRange: (spell: any) => number;
	var KinkyDungeonPlayerDamage: any;
	var KinkyDungeonPlayerWeapon: string;
	var KinkyDungeonWeapons: Record<string, any>;
	var KDMapData: any;
	var KDEventMapInventory: Record<string, Record<string, (e: any, item: any, data: any, slot?: string) => void>>;
	var KDItemDataQuery: (item: any, key: string) => any;
	var KDItemDataSet: (item: any, key: string, val: any) => void;
	var KDEntityBuffedStat: (entity: any, stat: string, ...args: any[]) => number;
}
