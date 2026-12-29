import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair } from '@solana/web3.js';
import { pathForSquad, squadFromPath } from './squadPath.ts';

const squad = Keypair.generate().publicKey.toBase58();
const other = Keypair.generate().publicKey.toBase58();
const transaction = Keypair.generate().publicKey.toBase58();

describe('squadFromPath', () => {
  test('reads the squad on every squad page', () => {
    for (const rest of ['', '/', '/config', '/transactions', `/transactions/${transaction}`]) {
      assert.deepEqual(squadFromPath(`/${squad}${rest}`), { kind: 'squad', address: squad });
    }
  });

  test('finds no squad on the pages that have none in their URL', () => {
    for (const path of ['/', '', '/config', '/create', '/settings', '/settings/', '/Settings']) {
      assert.deepEqual(squadFromPath(path), { kind: 'none' }, path);
    }
  });

  test('reports a first segment that is not an address', () => {
    const paths = [
      '/transactions',
      '/config/transactions',
      `/${squad.slice(0, 20)}`,
      // One letter more can still be an address: some keys are shorter than 44 letters.
      `/${squad}${squad}`,
      `/%20${squad}`,
      '/%E0%A4%A',
    ];
    for (const path of paths) assert.deepEqual(squadFromPath(path), { kind: 'invalid' }, path);
  });

  test('decodes the segment as the router does', () => {
    const encoded = `%${squad.charCodeAt(0).toString(16)}${squad.slice(1)}`;
    assert.deepEqual(squadFromPath(`/${encoded}/config`), { kind: 'squad', address: squad });
  });
});

describe('pathForSquad', () => {
  test('keeps the page', () => {
    assert.equal(pathForSquad(`/${squad}`, other), `/${other}`);
    assert.equal(pathForSquad(`/${squad}/stake`, other), `/${other}/stake`);
    assert.equal(pathForSquad(`/${squad}/transactions`, other), `/${other}/transactions`);
  });

  test('leaves a transaction, which belongs to one squad', () => {
    assert.equal(
      pathForSquad(`/${squad}/transactions/${transaction}`, other),
      `/${other}/transactions`
    );
  });

  test('opens the squad from a page without one', () => {
    for (const path of ['/', '/settings', '/config', '/not-an-address/transactions']) {
      assert.equal(pathForSquad(path, other), `/${other}`);
    }
  });
});
