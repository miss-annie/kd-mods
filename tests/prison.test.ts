import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createMockState, installKDGlobals, RESTRAINT_DEFS } from './helpers/mockKD';

const state = createMockState();
installKDGlobals(state, true);

await import('../src/index');
const { getActiveChannels, startOrAdvanceChannel } = await import('../src/progressiveBondage');

const g = globalThis as any;

describe('Prison Guards, Uniforms, Leash Pull & Parole Stealth', () => {
	beforeEach(() => {
		installKDGlobals(state, false);
	});

	it('progressively applies and locks guard restraints and prison uniforms', () => {
		const guard = {
			id: 400, x: 5, y: 6, hp: 15, CurrentAction: 'jailAddRestraints',
			CurrentRestraintSwapGroup: 'ItemArms', Enemy: { name: 'Guard', power: 2 }
		};
		g.KinkyDungeonEntities.push(guard);
		g.KinkyDungeonGetJailRestraintForGroup = () => ({ restraint: RESTRAINT_DEFS.SturdyRope, variant: '' });

		g.KDGuardActions.jailAddRestraints.handle(guard, 5, 5, 1);
		assert.ok(getActiveChannels()['400_SturdyRope'], 'Guard jailAddRestraints starts progressive channel');

		// Uniform apply also uses progressive channel
		g.KDGameData.AnnieChannels = {};
		g.KDPrisonGetGroups = () => ({ itemsToApply: [{ item: 'SturdyRope', variant: '' }] });
		g.KDDoUniformApply(g.KinkyDungeonPlayerEntity, guard, ['ItemArms'], 'Red', 2);
		assert.ok(getActiveChannels()['400_SturdyRope']?.source === 'uniform');
	});

	it('handles leash pull tension, success snapping tether, and parole stealth aggro suppression', () => {
		const collar = { id: 90, name: 'RopeLivingCollar', tightness: 5, lock: '' };
		state.wornItems.push(collar);
		const leasher = { id: 401, x: 5, y: 6, hp: 10, Enemy: { name: 'Guard', power: 1 } };
		g.KinkyDungeonEntities.push(leasher);
		g.KinkyDungeonPlayerEntity.leash = { entity: 401, length: 1, restraintID: 90 };

		// Failed pull builds tension streak (moving away from leasher at (5,6) to (5,3))
		g.KDRandom = () => 0.01;
		g.KinkyDungeonUpdateTether(1, true, g.KinkyDungeonPlayerEntity, 5, 3);
		assert.equal(g.KDGameData.AnnieLeashPulls, 1);

		// Nat 20 snaps leash & stuns holder
		g.KDRandom = () => 0.99;
		const res = g.KinkyDungeonUpdateTether(1, true, g.KinkyDungeonPlayerEntity, 5, 3);
		assert.equal(res, false);
		assert.ok(leasher.stun >= 1);

		// Parole stealth suppresses aggro when annieStealthSlip flag is active
		g.KDGameData.PrisonerState = 'parole';
		g.KinkyDungeonFlags.set('annieStealthSlip', 3);
		const aggroRes = g.KinkyDungeonAggroAction('struggle', { enemy: leasher });
		assert.equal(aggroRes, undefined, 'Parole stealth flag should suppress guard aggro');
	});

	it('clears combat channels on jail event and emits second-person custody narrative', () => {
		const bandit = { id: 402, x: 5, y: 6, hp: 10, Enemy: { name: 'Bandit', power: 2 } };
		g.KinkyDungeonEntities.push(bandit);
		startOrAdvanceChannel(bandit, g.KinkyDungeonPlayerEntity, RESTRAINT_DEFS.SturdyRope, '');
		assert.ok(getActiveChannels()['402_SturdyRope']);

		g.KinkyDungeonGoddessRep.Prisoner = 40;
		g.KDEventMapGeneric.jail.KDAnnieJail('jail', {});
		assert.equal(getActiveChannels()['402_SturdyRope'], undefined, 'Combat channel cleared on jail');
		assert.ok(state.sentMessages.some(m => m.includes('Defiance')));
	});
});
