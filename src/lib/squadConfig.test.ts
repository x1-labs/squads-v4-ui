import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair } from '@solana/web3.js';
import type { SavedSquad } from '../types/squad';
import { parseSquadConfig, withSquad } from './squadConfig.ts';

const saved = (name: string): SavedSquad => ({
  address: Keypair.generate().publicKey.toBase58(),
  name,
  addedAt: 1,
  fromEnv: false,
});

describe('withSquad', () => {
  test('keeps the name of a squad that is already saved', () => {
    const treasury = saved('Treasury');
    const config = { squads: [treasury], selectedSquad: treasury.address };
    const again = { ...treasury, name: 'Squad abcd...wxyz', addedAt: 2 };
    assert.deepEqual(withSquad(config, again), config);
  });

  test('adds a new squad and leaves the selection alone', () => {
    const [first, second] = [saved('First'), saved('Second')];
    const config = { squads: [first], selectedSquad: first.address };
    assert.deepEqual(withSquad(config, second), {
      squads: [first, second],
      selectedSquad: first.address,
    });
  });

  test('selects a new or saved squad when asked to', () => {
    const [first, second] = [saved('First'), saved('Second')];
    const both = { squads: [first, second], selectedSquad: second.address };
    const config = { squads: [first], selectedSquad: first.address };
    assert.deepEqual(withSquad(config, second, true), both);
    assert.deepEqual(withSquad({ ...both, selectedSquad: first.address }, second, true), both);
  });

  test('selects the squad when none is selected', () => {
    const first = saved('First');
    const empty = { squads: [], selectedSquad: null };
    assert.equal(withSquad(empty, first).selectedSquad, first.address);
    const unselected = { squads: [first], selectedSquad: null };
    assert.equal(withSquad(unselected, first).selectedSquad, first.address);
  });
});

describe('parseSquadConfig', () => {
  const empty = { squads: [], selectedSquad: null };

  test('reads a stored config', () => {
    const treasury = saved('Treasury');
    const config = { squads: [treasury], selectedSquad: treasury.address };
    assert.deepEqual(parseSquadConfig(JSON.stringify(config)), config);
  });

  test('is empty when nothing is stored or it cannot be read', () => {
    for (const stored of [null, '', '{', 'null', '[]', '{"squads":"x"}']) {
      assert.deepEqual(parseSquadConfig(stored), empty, String(stored));
    }
  });

  test('drops what is not an address, so it cannot crash the page', () => {
    const treasury = saved('Treasury');
    const stored = JSON.stringify({
      squads: [null, { address: 'not-an-address', name: 'Bad' }, { address: 7 }, treasury],
      selectedSquad: 'not-an-address',
    });
    assert.deepEqual(parseSquadConfig(stored), { squads: [treasury], selectedSquad: null });
  });

  test('keeps a squad whose name is not text, without the name', () => {
    const treasury = saved('Treasury');
    const stored = JSON.stringify({ squads: [{ ...treasury, name: 7 }], selectedSquad: null });
    assert.deepEqual(parseSquadConfig(stored).squads, [{ ...treasury, name: '' }]);
  });
});
