import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createMockState, installKDGlobals, RESTRAINT_DEFS } from './helpers/mockKD';

const state = createMockState();
installKDGlobals(state, true);

await import('../src/index');
const { getActiveChannels, startOrAdvanceChannel } = await import('../src/progressiveBondage');

const g = globalThis as any;

describe('Player Bondage, NPC Tying, Loot Return & HUD Controls', () => {
	beforeEach(() => {
		installKDGlobals(state, false);
	});

	it('runs interruptible 3-stage self-bondage equip + pause/resume/stop + auto-bondage toggle', () => {
		g.KDInputTypes.equip({ name: 'SturdyRope', id: 1 });
		const ch = Object.values(getActiveChannels()).find((c: any) => c.attackerId === -1) as any;
		assert.ok(ch && ch.isSelfBondage && ch.stage === 'apply', 'Self-equip starts interruptible Stage 1 channel');

		g.KDAnnieBondage.pause(ch.channelId);
		assert.equal(ch.paused, true);

		while (getActiveChannels()[ch.channelId] && ch.stage === 'apply') {
			g.KDAnnieBondage.resume(ch.channelId, true);
		}
		assert.ok(state.wornItems.some(w => w.name === 'SturdyRope'), 'Self-equip Stage 1 equips restraint');
		assert.equal(ch.stage, 'tighten');

		g.KDAnnieBondage.stop(ch.channelId);
		assert.equal(getActiveChannels()[ch.channelId], undefined, 'Stop cancels remaining tightening cleanly');
	});

	it('ties wounded/vulnerable NPCs with tightness metadata, bindStun, and returns bindings on kill but keeps on capture', () => {
		const wounded = { id: 50, x: 5, y: 6, hp: 5, Enemy: { name: 'Bandit', maxhp: 10, power: 1 } };
		g.KinkyDungeonEntities.push(wounded);
		assert.equal(g.KDCanApplyBondage(wounded), true, 'Wounded <=50% HP enemy should be tieable');

		g.KDGameData.BondageTarget = 50;
		g.KDInventoryAction.Bondage.click(g.KinkyDungeonPlayerEntity, { name: 'IronManacles', ...RESTRAINT_DEFS.IronManacles });
		const ch = Object.values(getActiveChannels()).find((c: any) => c.targetId === 50) as any;
		assert.ok(ch && ch.lockType === 'Red', 'Lockable NPC bondage picks up DefaultLock');

		wounded.stun = 3; // helpless so victim cannot escape during test
		while (getActiveChannels()[ch.channelId]) {
			g.KDAnnieBondage.resume(ch.channelId, true);
		}
		assert.ok((wounded.boundLevel || 0) > 0 && (wounded as any).bindStun >= 2, 'Completed NPC lock binds & stuns');

		// Kill returns physical bindings as floor loot (deduped by id, excluding conjured)
		const killed = { id: 200, x: 7, y: 8, hp: 0, playerdmg: 4, Enemy: { name: 'Bandit', maxhp: 10 } };
		state.npcRestraints[200] = {
			Arms: { id: 101, name: 'LeatherHarness', lock: '' },
			Torso: { id: 101, name: 'LeatherHarness', lock: '' },
			Wrists: { id: 102, name: 'IronManacles', inventoryVariant: 'FineManacles', lock: 'Red' },
			Legs: { id: 103, name: 'MagicRope', conjured: true, lock: '' }
		};
		g.KDEventMapGeneric.afterDamageEnemy.KDAnnieCounterplayHit('afterDamageEnemy', {
			enemy: killed, dmg: 4, miss: false, faction: 'Player'
		});
		for (const h of Object.values(g.KDEventMapGeneric.kill || {}) as any[]) {
			h('kill', { enemy: killed, capture: true });
		}
		assert.equal(state.droppedLoot.length, 2, 'Killed target drops 2 deduplicated non-conjured bindings');

		// Capture keeps bindings on prisoner
		const captive = { id: 201, x: 7, y: 8, hp: 0, Enemy: { name: 'Bandit', maxhp: 10 } };
		state.npcRestraints[201] = { Arms: { id: 201, name: 'SturdyRope', lock: '' } };
		const beforeCount = state.droppedLoot.length;
		for (const h of Object.values(g.KDEventMapGeneric.capture || {}) as any[]) {
			h('capture', { enemy: captive });
		}
		for (const h of Object.values(g.KDEventMapGeneric.kill || {}) as any[]) {
			h('kill', { enemy: captive, capture: true });
		}
		assert.equal(state.droppedLoot.length, beforeCount, 'Captured prisoner keeps bindings');
	});

	it('renders HUD controls, incoming banner, hotkeys, and right-click binding spells with 10x displayed MP', () => {
		const guard = { id: 10, x: 5, y: 6, hp: 10, Enemy: { name: 'Guard', power: 2 } };
		g.KinkyDungeonEntities.push(guard);
		startOrAdvanceChannel(guard, g.KinkyDungeonPlayerEntity, RESTRAINT_DEFS.SturdyRope, '');

		g.KinkyDungeonDrawInterface(true);
		assert.equal(state.drawnButtons.AnnieAutoBondageToggle?.options?.hotkeyPress, ';');
		assert.ok(state.drawnPanels.annieIncomingBondageBg, 'Incoming bondage banner should draw');

		// Right-click menu binding spells show 10x MP (0.5 internal -> 5 MP, 3.5 -> 35 MP)
		g.KinkyDungeonTargetX = 5;
		g.KinkyDungeonTargetY = 6;
		g.KinkyDungeonSpells = [
			{ name: 'BindWrapping', tags: ['binding'], bind: 5, manacost: 0.5, range: 3 },
			{ name: 'RopeBoltLaunch', tags: ['binding'], bind: 4, manacost: 3.5, range: 5 }
		];
		g.KDGameData.PreviousWeapon = ['RopeWhip'];

		const ctx = g.KDGetContextActions.Game(true, 100, 100);
		assert.ok(ctx.options.includes('AnnieBindSpell_BindWrapping'));
		assert.ok(ctx.optionText.AnnieBindSpell_BindWrapping.includes('(5 MP)'));
		assert.ok(ctx.optionText.AnnieBindSpell_RopeBoltLaunch.includes('(35 MP)'));
		assert.equal(ctx.optionGrey.AnnieBindSpell_RopeBoltLaunch, true);
		assert.ok(ctx.options.includes('AnnieSwitchBindWeapon'));
	});
});
