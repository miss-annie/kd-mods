import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createMockState, installKDGlobals, RESTRAINT_DEFS, runWorldTick } from './helpers/mockKD';

const state = createMockState();
installKDGlobals(state, true);

await import('../src/index');
const { getActiveChannels, startOrAdvanceChannel, attemptSprintSlipLooseStage2 } = await import('../src/progressiveBondage');

const g = globalThis as any;

describe('Living Locks, Living Collars & Enemy Counterplay', () => {
	beforeEach(() => {
		installKDGlobals(state, false);
	});

	it('selects evasion-scaled living lock targets (min 1), deduplicates per enemy, and halts tightening when locked loose', () => {
		const rope = { name: 'SturdyRope', tightness: 0, lock: '' };
		const cuffs = { name: 'LeatherCuffs', tightness: 0, lock: '' };
		const manacles = { name: 'IronManacles', tightness: 0, lock: '' };
		state.wornItems.push(rope, cuffs, manacles);

		// Active tightening channel on SturdyRope
		g.KDGameData.AnnieChannels['living_SturdyRope'] = {
			channelId: 'living_SturdyRope',
			attackerId: -2,
			targetId: -1,
			restraintName: 'SturdyRope',
			stage: 'tighten',
			stageProgress: 1,
			stageMaxProgress: 4,
			isSelfBondage: false,
			lockType: '',
			source: 'living',
			livingName: 'Living Rope',
			paused: false,
			advancedThisTurn: false,
			stalledTurns: 0,
			itemSize: 'medium'
		};

		// High evasion (low evasion factor 0.3 -> ~17% chance) + roll 0.99 => min 1 target guaranteed
		g.KinkyDungeonPlayerEvasion = () => 0.30;
		g.KDRandom = () => 0.99;
		const lockEnemy = { id: 500, x: 5, y: 5, hp: 5, Enemy: { name: 'LockRed', power: 2, suicideOnLock: true } };

		// Vanilla Lock enemy calls GenerateLock + Lock in a loop; mod must deduplicate per enemy per turn
		const lockType = g.KinkyDungeonGenerateLock(true, 2, false, undefined, { enemy: lockEnemy });
		g.KinkyDungeonLock(rope, lockType);
		g.KinkyDungeonLock(cuffs, lockType);
		g.KinkyDungeonLock(manacles, lockType);

		const lockChannels = Object.values(getActiveChannels()).filter((c: any) => c.channelId.startsWith('living_lock_'));
		assert.equal(lockChannels.length, 1, 'High evasion must limit living lock to min 1 target');
		assert.equal(rope.lock, '', 'Living lock starts progressive Stage 3 channel instead of instant lock');

		// Tick until the living lock finishes on the loose restraint
		for (let i = 0; i < 6; i++) runWorldTick();

		const lockedItem = state.wornItems.find(w => w.lock === 'Red');
		assert.ok(lockedItem, 'Target restraint should now be locked');
		if (lockedItem.name === 'SturdyRope') {
			assert.equal(lockedItem.tightness, 0, 'Locked-loose restraint must stay loose');
			assert.equal(getActiveChannels()['living_SturdyRope'], undefined, 'Tightening channel must halt once locked loose');
		}

		// Locked-while-loose grants +12% struggle escape bonus
		const baseCalc = { restraint: { name: 'SturdyRope', tightness: 5, lock: 'Red' }, escapeChance: 0.20 };
		const looseCalc = { restraint: { name: 'SturdyRope', tightness: 0, lock: 'Red' }, escapeChance: 0.20 };
		g.KDEventMapGeneric.perksStruggleCalc.KDAnnieStrugglePerks('perksStruggleCalc', baseCalc);
		g.KDEventMapGeneric.perksStruggleCalc.KDAnnieStrugglePerks('perksStruggleCalc', looseCalc);
		assert.ok(looseCalc.escapeChance - baseCalc.escapeChance >= 0.119, 'Locked-loose should grant +12% escape chance');
	});

	it('scales living collar spread/lock progressively, pauses on Disenchant, cancels on collar removal, and shows HUD cue', () => {
		const livingCollar = { name: 'RopeLivingCollar', tightness: 5, lock: '', data: { livingTimer: 57, livingFreq: 60 } };
		state.wornItems.push(livingCollar);
		g.KDGameData.AnnieSkills.escapeLevel = 5;

		// HUD warning badge appears when livingTimer <= 5
		const hudStats: Record<string, any> = {};
		g.KDEventMapGeneric.drawBuffIcons.KDAnnieBondageBuff('drawBuffIcons', { stats: hudStats });
		assert.ok(hudStats.annieCollarSpread, 'Imminent collar spread badge should render when livingTimer <= 5');

		// Trigger collar spread -> latches loosely into collar-linked Stage 2 channel & slows next livingFreq
		g.KDEventMapInventory.tick.livingRestraints(
			{ frequencyMin: 10, frequencyMax: 60 },
			livingCollar,
			{ delta: 1, mode: 'spread', restraint: RESTRAINT_DEFS.SturdyRope, lock: 'Red', nextFreq: 20 }
		);
		const spreadItem = state.wornItems.find(w => w.name === 'SturdyRope');
		assert.ok(spreadItem, 'Collar spread should equip restraint loosely');
		assert.equal(spreadItem.tightness, 0);
		assert.equal(spreadItem.lock, '');
		assert.ok(livingCollar.data.livingFreq > 20, 'Escape Mastery should slow next collar spread cadence');

		const collarCh = getActiveChannels()['living_SturdyRope'];
		assert.equal(collarCh?.sourceCollarName, 'RopeLivingCollar');

		// Disenchant pauses the collar channel
		runWorldTick(); // grace tick
		state.buffStats.Disenchant = 1;
		runWorldTick();
		assert.equal(collarCh.paused, true, 'Disenchant should pause collar-linked channel');
		assert.equal(collarCh.stageProgress, 0);
		state.buffStats.Disenchant = 0;

		// Removing the collar immediately cancels its unfinished channel
		state.wornItems.splice(state.wornItems.indexOf(livingCollar), 1);
		runWorldTick();
		assert.equal(getActiveChannels()['living_SturdyRope'], undefined, 'Removing collar cancels linked channel');
	});

	it('handles enemy CC/hit/struggle counterplay, sprint-slip Stage 2, and Escape-scaled decay', () => {
		const rope = { name: 'SturdyRope', tightness: 0, lock: '' };
		state.wornItems.push(rope);
		const stunned = { id: 30, x: 5, y: 6, hp: 10, stun: 2, Enemy: { name: 'Guard' } };
		const blinded = { id: 31, x: 6, y: 5, hp: 10, blind: 2, Enemy: { name: 'Guard' } };
		const hitTarget = { id: 32, x: 4, y: 5, hp: 10, Enemy: { name: 'Guard' } };
		g.KinkyDungeonEntities.push(stunned, blinded, hitTarget);

		g.KDGameData.AnnieChannels = {
			'30_SturdyRope': {
				channelId: '30_SturdyRope', attackerId: 30, targetId: -1, restraintName: 'SturdyRope',
				stage: 'apply', stageProgress: 1, stageMaxProgress: 2, isSelfBondage: false, lockType: '', paused: false, itemSize: 'medium'
			},
			'31_SturdyRope': {
				channelId: '31_SturdyRope', attackerId: 31, targetId: -1, restraintName: 'SturdyRope',
				stage: 'tighten', stageProgress: 1, stageMaxProgress: 3, isSelfBondage: false, lockType: '', paused: false, itemSize: 'medium'
			},
			'32_LeatherCuffs': {
				channelId: '32_LeatherCuffs', attackerId: 32, targetId: -1, restraintName: 'LeatherCuffs',
				stage: 'apply', stageProgress: 1, stageMaxProgress: 2, isSelfBondage: false, lockType: '', paused: false, itemSize: 'medium'
			}
		};

		runWorldTick();
		assert.equal(getActiveChannels()['30_SturdyRope'], undefined, 'Stunned enemy Stage 1 breaks immediately');
		assert.equal(getActiveChannels()['31_SturdyRope']?.paused, true, 'Blinded enemy Stage 2 pauses');

		// Hit breaks Stage 1
		g.KDEventMapGeneric.afterDamageEnemy.KDAnnieCounterplayHit('afterDamageEnemy', {
			enemy: hitTarget, dmg: 3, miss: false, faction: 'Player'
		});
		assert.equal(getActiveChannels()['32_LeatherCuffs'], undefined, 'Hit breaks Stage 1');

		// Sprint slip escapes loose Stage 2
		blinded.blind = 0;
		runWorldTick(); // unpause
		g.KDRandom = () => 0.99; // nat 20
		assert.equal(attemptSprintSlipLooseStage2(true), true, 'Sprint-slip should shake off loose Stage 2 restraint');
		assert.equal(state.wornItems.length, 0);
		assert.equal(getActiveChannels()['31_SturdyRope'], undefined);

		// Kill event immediately clears attacker channels
		const guard = { id: 82, x: 5, y: 6, hp: 5, Enemy: { name: 'Guard', power: 2 } };
		g.KinkyDungeonEntities.push(guard);
		startOrAdvanceChannel(guard, g.KinkyDungeonPlayerEntity, RESTRAINT_DEFS.SturdyRope, '');
		assert.ok(getActiveChannels()['82_SturdyRope']);
		g.KDEventMapGeneric.kill.KDAnnieClearAttacker_kill('kill', { enemy: guard });
		assert.equal(getActiveChannels()['82_SturdyRope'], undefined);
	});
});
