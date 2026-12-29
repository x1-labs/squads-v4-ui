import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, PublicKey } from '@solana/web3.js';
import { isPublickey } from './isPublickey.ts';
import { parseAddressList } from './spendingLimits.ts';

const address = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

/** `address` with the first Latin letter replaced by a character that looks the same. */
const lookAlikes: [string, string][] = [
  ['Cyrillic A', address.replace('A', '\u0410')],
  ['Cyrillic e', address.replace('e', '\u0435')],
  ['Greek E', address.replace('E', '\u0395')],
  ['full-width j', address.replace('j', '\uff4a')],
];

describe('isPublickey', () => {
  test('accepts real addresses', () => {
    assert.equal(isPublickey(address), true);
    assert.equal(isPublickey('11111111111111111111111111111111'), true);
    assert.equal(isPublickey('BPFLoaderUpgradeab1e11111111111111111111111'), true);
    for (let i = 0; i < 50; i++) {
      assert.equal(isPublickey(Keypair.generate().publicKey.toBase58()), true);
    }
  });

  for (const [name, lookAlike] of lookAlikes) {
    test(`rejects a look-alike character: ${name}`, () => {
      assert.notEqual(lookAlike, address);
      assert.equal(isPublickey(lookAlike), false);
    });
  }

  test('rejects characters that base58 leaves out', () => {
    for (const char of ['0', 'O', 'I', 'l', '+', '-']) {
      assert.equal(isPublickey(address.replace('d', char)), false, char);
    }
  });

  test('rejects surrounding white space and invisible characters', () => {
    for (const bad of [` ${address}`, `${address} `, `${address}\n`, `${address}\u200b`]) {
      assert.equal(isPublickey(bad), false, JSON.stringify(bad));
    }
  });

  test('rejects text that does not decode to 32 bytes', () => {
    assert.equal(isPublickey(''), false);
    assert.equal(isPublickey(address.slice(0, -2)), false);
    assert.equal(isPublickey(`${address}1`), false);
    assert.equal(isPublickey('z'.repeat(44)), false);
  });

  test('rejects a missing value', () => {
    assert.equal(isPublickey(null as unknown as string), false);
    assert.equal(isPublickey(undefined as unknown as string), false);
  });
});

describe('parseAddressList', () => {
  test('names an address that has a look-alike character', () => {
    for (const [, lookAlike] of lookAlikes) {
      assert.deepEqual(parseAddressList(`${address}\n${lookAlike}`), {
        error: `Invalid address: ${lookAlike}`,
      });
    }
  });
});
