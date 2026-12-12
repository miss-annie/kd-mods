/**
 * Shared Kinky Dungeon runtime mock for Node unit tests.
 */

export interface MockState {
	wornItems: any[];
	sentMessages: string[];
	sentInputs: any[];
	drawnButtons: Record<string, any>;
	drawnPanels: Record<string, any>;
	npcRestraints: Record<number, Record<string, any>>;
	droppedLoot: any[];
	buffStats: Record<string, number>;
}

export const TEXT_MAP: Record<string, string> = {
	NameAnimChastity: 'Flying Chastity Belt',
	NameFlameWitch: 'Flame Witch',
	NameLockRed: 'Red Lock',
	KinkyRedLock: 'Red Lock',
	KinkyBlueLock: 'Blue Lock',
	KinkyCyberLock: 'Cyber Lock'
};

export const RESTRAINT_DEFS: Record<string, any> = {
	HiSecArmbinder: { name: 'HiSecArmbinder', Group: 'ItemArms', weight: 10, power: 8, DefaultLock: 'Cyber', shrine: ['Metal'] },
	HiSecBoxbinder: { name: 'HiSecBoxbinder', Group: 'ItemArms', weight: 10, power: 8, DefaultLock: 'Cyber', shrine: ['Metal'] },
	PlainRope: { name: 'PlainRope', Group: 'ItemLegs', weight: 4, power: 3, shrine: ['Rope'] },
	SturdyRope: { name: 'SturdyRope', Group: 'ItemArms', weight: 6, power: 4, shrine: ['Rope'] },
	LeatherCuffs: { name: 'LeatherCuffs', Group: 'ItemArms', weight: 5, power: 4, shrine: ['Leather'] },
	IronManacles: { name: 'IronManacles', Group: 'ItemArms', weight: 8, power: 7, DefaultLock: 'Red', shrine: ['Metal'] },
	TinyRibbon: { name: 'TinyRibbon', Group: 'ItemWrists', weight: 1, power: 1, shrine: ['Rope'] },
	TrapBra: { name: 'TrapBra', Group: 'ItemBreast', weight: 6, power: 5, DefaultLock: 'Red', shrine: ['Metal'] },
	RopeLivingCollar: {
		name: 'RopeLivingCollar',
		Group: 'ItemNeck',
		weight: 6,
		power: 5,
		shrine: ['Rope'],
		events: [{ trigger: 'tick', type: 'livingRestraints', frequencyMin: 10, frequencyMax: 60 }]
	}
};

export function createMockState(): MockState {
	return {
		wornItems: [],
		sentMessages: [],
		sentInputs: [],
		drawnButtons: {},
		drawnPanels: {},
		npcRestraints: {},
		droppedLoot: [],
		buffStats: {}
	};
}

export function installKDGlobals(state: MockState, initEventMaps = false): void {
	const g = globalThis as any;
	state.wornItems.length = 0;
	state.sentMessages.length = 0;
	state.sentInputs.length = 0;
	state.droppedLoot.length = 0;
	for (const k of Object.keys(state.drawnButtons)) delete state.drawnButtons[k];
	for (const k of Object.keys(state.drawnPanels)) delete state.drawnPanels[k];
	for (const k of Object.keys(state.npcRestraints)) delete state.npcRestraints[Number(k)];
	for (const k of Object.keys(state.buffStats)) delete state.buffStats[k];

	g.KDGameData = {
		PlayerID: 1,
		PrisonerState: '',
		CurrentWeapon: 'Unarmed',
		PreviousWeapon: [],
		Collection: {},
		AnnieChannels: {},
		AnnieSkills: {
			bondageXP: 0,
			bondageLevel: 1,
			selfBondageXP: 0,
			selfBondageLevel: 1,
			escapeXP: 0,
			escapeLevel: 1,
			materialXP: {}
		}
	};
	g.KinkyDungeonPlayerEntity = { x: 5, y: 5, id: -1, player: true };
	g.KinkyDungeonEntities = [];
	g.KinkyDungeonStatStamina = 10;
	g.KinkyDungeonStatStaminaMax = 10;
	g.KinkyDungeonStatMana = 2;
	g.KinkyDungeonStatManaMax = 10;
	g.KinkyDungeonStatDistraction = 0;
	g.KinkyDungeonStatDistractionMax = 10;
	g.KinkyDungeonStatWill = 10;
	g.KinkyDungeonStatWillMax = 10;
	g.KinkyDungeonPlayerTags = new Map();
	g.KinkyDungeonFlags = new Map();
	g.KinkyDungeonSetFlag = (flag: string, dur: number) => g.KinkyDungeonFlags.set(flag, dur);
	g.KinkyDungeonStatsChoice = new Map();
	g.KinkyDungeonGoddessRep = {};
	g.KinkyDungeonCurrentDress = 'Default';
	g.KinkyDungeonSpells = [];
	g.KinkyDungeonWeapons = {
		Unarmed: { name: 'Unarmed', dmg: 1 },
		RopeWhip: { name: 'RopeWhip', dmg: 2, bind: 4, bindType: 'Rope', range: 2 }
	};
	g.KDRandom = () => 0.5;
	g.KinkyDungeonPlayerEvasion = () => 1.0;

	g.KinkyDungeonIsHandsBound = () => false;
	g.KinkyDungeonIsArmsBound = () => false;
	g.KinkyDungeonSlowLevel = 0;
	g.KinkyDungeonAllRestraint = () => state.wornItems;
	g.KinkyDungeonAllRestraintDynamic = () => state.wornItems.map(item => ({ item, host: null }));
	g.KinkyDungeonGetRestraintItem = (group: string) => state.wornItems.find(w => RESTRAINT_DEFS[w.name]?.Group === group) || null;
	g.KinkyDungeonGetRestraintByName = (name: string) => RESTRAINT_DEFS[name] || null;
	delete g.KDRestraintsByName;

	g.KDRestraint = (item: any) => (item?.name && RESTRAINT_DEFS[item.name]) || item;
	g.KDGetRestraintName = (r: any) => {
		if (!r) return '';
		if (r.name === 'TrapBra') return 'Steel Chastity Bra';
		return r.name;
	};
	g.KDGetItemNameString = (name: string) => name;
	g.HasText = (key: string) => key in TEXT_MAP;
	g.TextGet = (key: string) => TEXT_MAP[key] || key;
	g.KinkyDungeonIsLockable = () => true;
	g.KDLockableRestraints = () => state.wornItems.filter(w => !w.lock);
	g.KDCalcRestraintBlock = () => 0;
	g.KDEntityBuffedStat = (_e: any, stat: string) => state.buffStats[stat] || 0;
	g.KDItemDataQuery = (item: any, key: string) => item?.data?.[key];
	g.KDItemDataSet = (item: any, key: string, val: any) => {
		if (!item.data) item.data = {};
		item.data[key] = val;
	};
	g.KinkyDungeonGetManaCost = (spell: any) => spell?.manacost || 0;
	g.KinkyDungeonHasMana = (cost: number) => g.KinkyDungeonStatMana >= cost;
	g.KDNearbyEnemies = (x: number, y: number, r: number) =>
		g.KinkyDungeonEntities.filter((e: any) => e && Math.hypot((e.x || 0) - x, (e.y || 0) - y) <= r);
	g.KDLookupID = (id: number) => g.KinkyDungeonEntities.find((e: any) => e && e.id === id) || null;
	g.KDGetFaction = (e: any) => e?.faction || 'Enemy';
	g.KDGetEffLevel = () => 2;
	g.KDistChebyshev = (x1: number, y1: number, x2: number, y2: number) => Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2));
	g.KDistEuclidean = (x1: number, y1: number, x2: number, y2: number) => Math.hypot(x1 - x2, y1 - y2);
	g.KinkyDungeonCheckLOS = (_e1: any, _e2: any, dist: number, maxRange: number) => dist <= maxRange;
	g.KDUpdateMoveToEntity = () => {};
	g.KDBreakTether = () => {};
	g.KDTieUpEnemy = (enemy: any, amount: number) => {
		enemy.boundLevel = (enemy.boundLevel || 0) + amount;
	};
	g.KDGetNPCRestraints = (id: number) => state.npcRestraints[id] || {};
	g.KDSetNPCRestraint = (id: number, slot: string, item: any) => {
		if (!state.npcRestraints[id]) state.npcRestraints[id] = {};
		state.npcRestraints[id][slot] = item;
	};
	g.KinkyDungeonGroundItems = state.droppedLoot;
	g.KDMapData = { GroundItems: state.droppedLoot };
	g.KinkyDungeonInventoryAdd = () => {};
	g.KinkyDungeonSendTextMessage = (_p: number, text: string) => {
		state.sentMessages.push(text);
	};
	g.KDSendInput = (type: string, data: any) => {
		state.sentInputs.push({ type, data });
	};
	g.DrawButtonKDEx = (name: string, fn: any, enabled: boolean, x: number, y: number, w: number, h: number, label: string, color: string, img?: string, hover?: string, disabled?: boolean, noBorder?: boolean, bg?: string, fontSize?: number, centered?: boolean, options?: any) => {
		state.drawnButtons[name] = { name, fn, enabled, x, y, w, h, label, color, options };
		return false;
	};
	g.kdcanvas = {};
	g.kdpixisprites = {};
	g.FillRectKD = (_ctx: any, _map: any, name: string, rect: any) => {
		if (name) state.drawnPanels[name] = rect;
	};
	g.DrawRectKD = (_ctx: any, _map: any, name: string, rect: any) => {
		if (name) state.drawnPanels[name] = rect;
	};
	g.DrawTextFitKD = () => {};
	g.KDDraw = (_ctx: any, _map: any, name: string, _img: any, Left: number, Top: number, Width: number, Height: number) => {
		state.drawnPanels[name] = { Left, Top, Width, Height };
	};
	g.KDModConfigs = {};
	g.KDModSettings = {};
	g.KinkyDungeonInventory = new Map([
		['restraint', new Map()],
		['looserestraint', new Map()],
		['weapon', new Map()]
	]);

	if (initEventMaps) {
		g.KDEventMapGeneric = {};
		g.KDEventMapInventory = {
			tick: {
				livingRestraints: (_e: any, item: any, data: any) => {
					if (data?.mode === 'spread' && data.restraint) {
						g.KinkyDungeonAddRestraintIfWeaker(data.restraint, 3, true, data.lock || '');
					} else if (data?.mode === 'lock' && data.targetItem) {
						g.KinkyDungeonLock(data.targetItem, data.lock || 'Red');
					}
					if (item?.data) {
						item.data.livingTimer = 0;
						item.data.livingFreq = data?.nextFreq ?? 20;
					}
				}
			}
		};
		g.KDRunBondageResist = () => [];
		g.KinkyDungeonGenerateLock = () => 'Red';
		g.KinkyDungeonAddRestraintIfWeaker = (r: any, tightness: number, _bypass: boolean, lock: string) => {
			const existing = state.wornItems.find(w => w.name === r.name);
			if (!existing) {
				state.wornItems.push({ name: r.name, tightness: tightness || 0, lock: lock || '' });
			}
			return 1;
		};
		g.KinkyDungeonLock = (item: any, lock: string) => {
			if (item) item.lock = lock;
		};
		g.KinkyDungeonRemoveRestraintSpecific = (item: any) => {
			const idx = state.wornItems.indexOf(item);
			if (idx >= 0) state.wornItems.splice(idx, 1);
		};
		g.KDInputTypes = {
			equip: (d: any) => {
				const def = RESTRAINT_DEFS[d?.name];
				if (def) g.KinkyDungeonAddRestraintIfWeaker(def, 0, true, '');
				return '';
			},
			equipRestraintGeneric: () => '',
			lock: (d: any) => {
				const item = state.wornItems.find(w => w.name === d?.name);
				if (item) g.KinkyDungeonLock(item, d.type || 'Red');
				return '';
			},
			addNPCRestraint: () => '',
			move: () => '',
			doattack: () => '',
			docapture: () => '',
			struggle: () => '',
			struggleCurse: () => '',
			tryCastSpell: () => '',
			autoprune: () => ''
		};
		g.KDInputSetNPCRestraint = (data: any) => {
			if (data?.npc && data?.slot && data?.restraint) {
				g.KDSetNPCRestraint(data.npc, data.slot, { name: data.restraint, lock: data.lock || '' });
			}
		};
		g.KDCanApplyBondageMsg = (t: any, p: any, extra?: any) => Boolean(extra && extra(t, p));
		g.KDCanApplyBondage = (t: any, p: any, extra?: any) => Boolean(extra && extra(t, p));
		g.KDInventoryAction = {
			Bondage: { click: () => {} }
		};
		g.KDGetContextActions = {
			Game: () => ({
				options: [],
				optionText: {},
				optionGrey: {},
				optionColor: {},
				optionActions: {}
			})
		};
		g.KinkyDungeonDrawInterface = () => {};
		g.KDGuardActions = {
			jailAddRestraints: { handle: () => {} },
			jailLockRestraints: { handle: () => {} }
		};
		g.KDDoUniformApply = () => 'Done';
		g.KinkyDungeonUpdateTether = () => true;
		g.KinkyDungeonAggroAction = () => 'aggro';
	}
}

export function runWorldTick(): void {
	const g = globalThis as any;
	for (const handler of Object.values(g.KDEventMapGeneric?.tick || {}) as any[]) {
		handler('tick', { delta: 1 });
	}
}
