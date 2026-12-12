import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const g = globalThis as any;

let wornItems: any[] = [];
let sentMessages: string[] = [];

const TEXT_MAP: Record<string, string> = {
	NameAnimChastity: 'Flying Chastity Belt',
	NameFlameWitch: 'Flame Witch',
	KinkyRedLock: 'Red Lock',
	KinkyCyberLock: 'Cyber Lock'
};

const RESTRAINT_DEFS: Record<string, any> = {
	HiSecArmbinder: { name: 'HiSecArmbinder', Group: 'ItemArms', weight: 10, power: 8, DefaultLock: 'Cyber', shrine: ['Metal'] },
	HiSecBoxbinder: { name: 'HiSecBoxbinder', Group: 'ItemArms', weight: 10, power: 8, DefaultLock: 'Cyber', shrine: ['Metal'] },
	PlainRope: { name: 'PlainRope', Group: 'ItemLegs', weight: 4, power: 3, shrine: ['Rope'] },
	SturdyRope: { name: 'SturdyRope', Group: 'ItemArms', weight: 6, power: 4, shrine: ['Rope'] },
	TinyRibbon: { name: 'TinyRibbon', Group: 'ItemWrists', weight: 1, power: 1, shrine: ['Rope'] },
	TrapBra: { name: 'TrapBra', Group: 'ItemBreast', weight: 6, power: 5, DefaultLock: 'Red', shrine: ['Metal'] }
};

function installMockGlobals(): void {
	wornItems = [];
	sentMessages = [];

	g.KDGameData = { PlayerID: 1, PrisonerState: '' };
	g.KinkyDungeonPlayerEntity = { x: 5, y: 5, id: -1 };
	g.KinkyDungeonEntities = [];
	g.KinkyDungeonStatStamina = 10;
	g.KinkyDungeonStatStaminaMax = 10;
	g.KinkyDungeonStatDistraction = 0;
	g.KinkyDungeonStatDistractionMax = 10;
	g.KinkyDungeonStatWill = 10;
	g.KinkyDungeonStatWillMax = 10;
	g.KinkyDungeonPlayerTags = new Map();
	g.KinkyDungeonFlags = new Map();
	g.KinkyDungeonStatsChoice = new Map();
	g.KinkyDungeonGoddessRep = {};
	g.KinkyDungeonCurrentDress = 'Default';
	g.KDRandom = () => 0.5;

	g.KinkyDungeonAllRestraint = () => wornItems;
	g.KinkyDungeonAllRestraintDynamic = () => wornItems.map(item => ({ item, host: null }));
	g.KinkyDungeonGetRestraintByName = (name: string) => RESTRAINT_DEFS[name] || null;
	// Intentionally leave KDRestraintsByName undefined to match KD v5.5.14 runtime
	delete g.KDRestraintsByName;

	g.KDRestraint = (item: any) => (item?.name && RESTRAINT_DEFS[item.name]) || item;
	g.KDGetRestraintName = (r: any) => {
		if (!r) return '';
		if (r.name === 'TrapBra') return 'Steel Chastity Bra';
		return r.name;
	};
	g.HasText = (key: string) => key in TEXT_MAP;
	g.TextGet = (key: string) => TEXT_MAP[key] || key;
	g.KinkyDungeonIsLockable = () => true;
	g.KinkyDungeonCalcRestraintBlock = () => 0;
	g.KDCalcRestraintBlock = () => 0;
	g.KinkyDungeonSendTextMessage = (_p: number, text: string) => {
		sentMessages.push(text);
	};
	g.KinkyDungeonAddRestraintIfWeaker = (r: any, tightness: number, _bypass: boolean, lock: string) => {
		const existing = wornItems.find(w => w.name === r.name);
		if (!existing) {
			wornItems.push({ name: r.name, tightness: tightness || 0, lock: lock || '' });
		}
		return 1;
	};
	g.KinkyDungeonLock = (item: any, lock: string) => {
		if (item) item.lock = lock;
	};
	g.KinkyDungeonRemoveRestraintSpecific = (item: any) => {
		const idx = wornItems.indexOf(item);
		if (idx >= 0) wornItems.splice(idx, 1);
	};
}

// Install baseline globals & event maps BEFORE dynamically importing mod entry point
installMockGlobals();
g.KDEventMapGeneric = {};
g.KDEventMapInventory = { tick: {} };
g.KDRunBondageResist = () => [];

await import('../src/index');
const { getActiveChannels, startOrAdvanceChannel } = await import('../src/progressiveBondage');

function runWorldTick(): void {
	for (const handler of Object.values(g.KDEventMapGeneric.tick || {}) as any[]) {
		handler('tick', { delta: 1 });
	}
}

describe('Combat Channels & Flame Witch Loop Fixes', () => {
	beforeEach(() => {
		installMockGlobals();
		g.KDGameData.AnnieChannels = {};
		g.KDGameData.AnnieSkills = {
			bondageXP: 0,
			bondageLevel: 1,
			selfBondageXP: 0,
			selfBondageLevel: 1,
			escapeXP: 0,
			escapeLevel: 1,
			materialXP: {}
		};
	});

	it('keeps Flame Witch committed to one restraint across alternating Armbinder/Boxbinder/Firebolt turns even at Escape Lv 8', () => {
		g.KDGameData.AnnieSkills.escapeLevel = 8;
		const flameWitch = { id: 901, x: 5, y: 6, hp: 20, Enemy: { name: 'FlameWitch', power: 4 } };
		g.KinkyDungeonEntities.push(flameWitch);

		let completedTurn = -1;
		for (let turn = 1; turn <= 30; turn++) {
			if (turn % 2 === 1) {
				// Simulate KD picking random restraints each bind turn (and another slot once Armbinder is worn)
				const candidate = wornItems.some(w => w.name === 'HiSecArmbinder')
					? RESTRAINT_DEFS.PlainRope
					: (turn % 4 === 1 ? RESTRAINT_DEFS.HiSecArmbinder : RESTRAINT_DEFS.HiSecBoxbinder);
				g.KDRunBondageResist(flameWitch, 'Witch', [{ r: candidate, v: null, iv: '' }], () => {});
			}
			// Even turns simulate Flame Witch shooting Firebolt instead of binding
			runWorldTick();

			const arm = wornItems.find(w => w.name === 'HiSecArmbinder');
			if (arm && arm.tightness === 5 && arm.lock === 'Cyber' && !getActiveChannels()['901_HiSecArmbinder']) {
				completedTurn = turn;
				break;
			}
		}

		assert.ok(completedTurn > 0 && completedTurn <= 25, `Expected completion within 25 turns, got ${completedTurn}`);
		assert.equal(wornItems.some(w => w.name === 'HiSecBoxbinder'), false, 'Should not start competing Boxbinder');
	});

	it('advances Stage 2/3 when KD passes a different slot restraint on subsequent attacks', () => {
		const bandit = { id: 101, x: 5, y: 6, hp: 12, Enemy: { name: 'Bandit', power: 2 } };
		g.KinkyDungeonEntities.push(bandit);

		// Fit SturdyRope until Stage 1 completes
		for (let i = 0; i < 4; i++) {
			g.KDRunBondageResist(bandit, 'Bandit', [{ r: RESTRAINT_DEFS.SturdyRope, v: null, iv: '' }], () => {});
			runWorldTick();
			if (wornItems.some(w => w.name === 'SturdyRope')) break;
		}
		assert.equal(wornItems.length, 1);
		assert.equal(wornItems[0].tightness, 0);
		assert.equal(getActiveChannels()['101_SturdyRope']?.stage, 'tighten');

		// Now KD picks PlainRope (ItemLegs) because ItemArms is occupied; bandit must still finish tightening SturdyRope first
		for (let i = 0; i < 6; i++) {
			g.KDRunBondageResist(bandit, 'Bandit', [{ r: RESTRAINT_DEFS.PlainRope, v: null, iv: '' }], () => {});
			runWorldTick();
			if (wornItems[0].tightness === 5) break;
		}

		assert.equal(wornItems[0].tightness, 5, 'SturdyRope should finish Stage 2 tightening');
		assert.equal(wornItems.some(w => w.name === 'PlainRope'), false, 'PlainRope should not start until SturdyRope finishes');
	});

	it('does not apply bogus Padlock fallback when enemy/restraint specifies no lock', () => {
		const bandit = { id: 102, x: 5, y: 6, hp: 10, Enemy: { name: 'Bandit', power: 2 } };
		g.KinkyDungeonEntities.push(bandit);

		for (let turn = 1; turn <= 12; turn++) {
			g.KDRunBondageResist(bandit, 'Bandit', [{ r: RESTRAINT_DEFS.PlainRope, v: null, iv: '' }], () => {});
			runWorldTick();
			const rope = wornItems.find(w => w.name === 'PlainRope');
			if (rope && rope.tightness === 5 && !getActiveChannels()['102_PlainRope']) break;
		}

		const rope = wornItems.find(w => w.name === 'PlainRope');
		assert.ok(rope, 'PlainRope should be equipped');
		assert.equal(rope.tightness, 5);
		assert.equal(rope.lock, '', 'Unlocked restraint must not get a bogus Padlock');
	});

	it('completes 1-turn stages immediately on creation instead of taking 2 turns', () => {
		const strongEnemy = { id: 103, x: 5, y: 6, hp: 15, Enemy: { name: 'Bandit', power: 6 } };
		g.KinkyDungeonEntities.push(strongEnemy);

		startOrAdvanceChannel(strongEnemy, g.KinkyDungeonPlayerEntity, RESTRAINT_DEFS.TinyRibbon, '');
		assert.ok(wornItems.some(w => w.name === 'TinyRibbon'), '1-turn Stage 1 should equip immediately');
		assert.equal(getActiveChannels()['103_TinyRibbon']?.stage, 'tighten', 'Channel should already transition to tighten');
	});

	it('prunes stale enemy Stage 2/3 channels if restraint is removed outside struggle or already locked', () => {
		const guard = { id: 104, x: 5, y: 6, hp: 10, Enemy: { name: 'Guard', power: 2 } };
		g.KinkyDungeonEntities.push(guard);
		const item = { name: 'SturdyRope', tightness: 0, lock: '' };
		wornItems.push(item);

		g.KDGameData.AnnieChannels['104_SturdyRope'] = {
			channelId: '104_SturdyRope',
			attackerId: 104,
			targetId: -1,
			restraintName: 'SturdyRope',
			stage: 'tighten',
			stageProgress: 1,
			stageMaxProgress: 3,
			isSelfBondage: false,
			lockType: 'Red',
			paused: false,
			advancedThisTurn: true,
			stalledTurns: 0,
			itemSize: 'medium'
		};

		// Remove restraint directly (simulating spell/key/cut)
		wornItems.length = 0;
		runWorldTick();
		assert.equal(getActiveChannels()['104_SturdyRope'], undefined, 'Stale tighten channel should be pruned');

		// Also verify Stage 3 channel pruned if restraint is already locked by another source
		wornItems.push({ name: 'SturdyRope', tightness: 5, lock: 'Blue' });
		g.KDGameData.AnnieChannels['104_SturdyRope'] = {
			channelId: '104_SturdyRope',
			attackerId: 104,
			targetId: -1,
			restraintName: 'SturdyRope',
			stage: 'lock',
			stageProgress: 1,
			stageMaxProgress: 2,
			isSelfBondage: false,
			lockType: 'Red',
			paused: false,
			advancedThisTurn: true,
			stalledTurns: 0,
			itemSize: 'medium'
		};
		runWorldTick();
		assert.equal(getActiveChannels()['104_SturdyRope'], undefined, 'Stale lock channel should be pruned when already locked');
	});

	it('ticks living restraints cleanly without KDRestraintsByName and emits localized event log prose', () => {
		const animChastity = { id: 77, x: 5, y: 5, hp: 10, Enemy: { name: 'AnimChastity', power: 3, suicideOnAdd: true } };
		g.KDRunBondageResist(animChastity, 'Metal', [{ r: RESTRAINT_DEFS.TrapBra, v: null, iv: '' }], () => {});

		for (let i = 0; i < 8; i++) {
			runWorldTick();
		}

		const bra = wornItems.find(w => w.name === 'TrapBra');
		assert.ok(bra, 'TrapBra should be worn');
		assert.equal(bra.tightness, 5);
		assert.equal(bra.lock, 'Red');
		assert.ok(sentMessages.some(m => m.includes('Flying Chastity Belt latches loosely onto you!')));
		assert.ok(sentMessages.some(m => m.includes('*CLICK!* Your Steel Chastity Bra snaps shut with a Red Lock!')));
		assert.equal(sentMessages.some(m => m.includes('AnimChastity') || m.includes('with a Red!')), false);
	});
});
