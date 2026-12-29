import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import anchor from '@coral-xyz/anchor';
import { Keypair } from '@solana/web3.js';
import { checkAnchorData } from './anchorData.ts';

// Node 22 does not find `BN` as a named export of this CommonJS package.
const { BN, BorshInstructionCoder } = anchor;

const loadIdl = (name: string) =>
  JSON.parse(readFileSync(new URL(`./${name}.json`, import.meta.url), 'utf8'));

const key = Keypair.generate().publicKey;

/** A valid value of an IDL type. `pick` chooses enum variants and whether an option is set. */
function sample(type: any, types: any[], pick: number): any {
  if (type === 'bool') return true;
  if (type === 'pubkey') return key;
  if (type === 'string') return 'abc';
  if (type === 'bytes') return Buffer.from([1, 2, 3]);
  if (/^[ui](8|16|32)$/.test(type)) return 7;
  if (/^[ui](64|128)$/.test(type)) return new BN(7);
  if (type.option) return pick % 2 ? sample(type.option, types, pick) : null;
  if (type.vec) return [0, 1].map(() => sample(type.vec, types, pick));
  if (type.array) {
    return Array.from({ length: type.array[1] }, () => sample(type.array[0], types, pick));
  }
  const def = types.find((t) => t.name === type.defined?.name)?.type;
  assert.ok(def, `no sample for ${JSON.stringify(type)}`);
  const fields = (list: any[] = []) =>
    Object.fromEntries(list.map((f) => [f.name, sample(f.type, types, pick)]));
  if (def.kind === 'struct') return fields(def.fields);
  const variant = def.variants[pick % def.variants.length];
  return { [variant.name]: fields(variant.fields) };
}

for (const name of [
  'squads-v4',
  'delegation_program',
  'stake_pool',
  'warp_bridge',
  'vesting',
  'burn_ledger',
]) {
  describe(name, () => {
    const idl = loadIdl(name);
    const coder = new BorshInstructionCoder(idl);

    for (const ix of idl.instructions) {
      test(`${ix.name}: accepts what the coder writes and rejects anything shorter`, () => {
        for (let pick = 0; pick < 8; pick++) {
          const args = Object.fromEntries(
            ix.args.map((a: any) => [a.name, sample(a.type, idl.types, pick)])
          );
          const data = coder.encode(ix.name, args);
          assert.deepEqual(checkAnchorData(idl, data), { name: ix.name, unreadBytes: 0 });
          assert.equal(coder.decode(data)?.name, ix.name);

          assert.deepEqual(checkAnchorData(idl, Buffer.concat([data, Buffer.alloc(2)])), {
            name: ix.name,
            unreadBytes: 2,
          });
          for (let length = ix.discriminator.length; length < data.length; length++) {
            assert.throws(() => checkAnchorData(idl, data.subarray(0, length)), /too short/);
          }
        }
      });
    }

    test('an unknown discriminator matches nothing', () => {
      assert.equal(checkAnchorData(idl, Buffer.alloc(8, 0xfe)), null);
      assert.equal(checkAnchorData(idl, Buffer.alloc(0)), null);
    });
  });
}

describe('forged lengths', () => {
  const forged = Buffer.from([0xff, 0xff, 0xff, 0xff]);

  test('a vector count larger than the data is rejected before any loop', () => {
    const idl = loadIdl('warp_bridge');
    const initialize = idl.instructions.find((ix: any) => ix.name === 'initialize');
    const data = Buffer.concat([Buffer.from(initialize.discriminator), forged]);
    assert.throws(() => checkAnchorData(idl, data), /too short/);
  });

  test('a vector of items with no size cannot hang the check', () => {
    const idl = {
      types: [{ name: 'Empty', type: { kind: 'struct' } }],
      instructions: [
        {
          name: 'x',
          discriminator: [1],
          args: [{ name: 'v', type: { vec: { defined: { name: 'Empty' } } } }],
        },
      ],
    };
    assert.throws(() => checkAnchorData(idl, Buffer.concat([Buffer.from([1]), forged])), /short/);
  });

  test('a type the check does not know is rejected', () => {
    const idl = {
      types: [],
      instructions: [{ name: 'x', discriminator: [1], args: [{ name: 'v', type: 'mystery' }] }],
    };
    assert.throws(() => checkAnchorData(idl, Buffer.from([1, 0, 0])), /not supported/);
  });

  test('an unknown enum variant is rejected', () => {
    const idl = loadIdl('stake_pool');
    const setFee = idl.instructions.find((ix: any) => ix.name === 'setFee');
    const data = Buffer.from([...setFee.discriminator, 200]);
    assert.throws(() => checkAnchorData(idl, data), /unknown value 200/);
  });
});
