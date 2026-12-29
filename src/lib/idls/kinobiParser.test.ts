import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Keypair } from '@solana/web3.js';
import {
  AuthorityType,
  TOKEN_PROGRAM_ID,
  createInitializeMint2Instruction,
  createInitializeMintInstruction,
  createSetAuthorityInstruction,
  createTransferCheckedInstruction,
  createUiAmountToAmountInstruction,
} from '@solana/spl-token';
import { KinobiIdlParser } from './kinobiParser.ts';

const tokenIdl = JSON.parse(readFileSync(new URL('./token_program.json', import.meta.url), 'utf8'));
const parser = new KinobiIdlParser(tokenIdl);

const account = Keypair.generate().publicKey;
const owner = Keypair.generate().publicKey;
const next = Keypair.generate().publicKey;

const setAuthority = (type: AuthorityType, newAuthority: typeof next | null) =>
  createSetAuthorityInstruction(account, owner, type, newAuthority).data;

/** A parser for one made-up instruction with the discriminator 1. */
const parserFor = (type: unknown, definedTypes: unknown[] = []) =>
  new KinobiIdlParser({
    program: {
      definedTypes,
      instructions: [
        { name: 'test', discriminator: [1], accounts: [], arguments: [{ name: 'value', type }] },
      ],
    },
  });
const u8 = { kind: 'numberTypeNode', format: 'u8', endian: 'le' };
const u32 = { kind: 'numberTypeNode', format: 'u32', endian: 'le' };

describe('SetAuthority', () => {
  const known = [
    [AuthorityType.MintTokens, 'MintTokens'],
    [AuthorityType.FreezeAccount, 'FreezeAccount'],
    [AuthorityType.AccountOwner, 'AccountOwner'],
    [AuthorityType.CloseAccount, 'CloseAccount'],
  ] as const;

  for (const [type, name] of known) {
    test(`${name}: names the authority and the new holder`, () => {
      const decoded = parser.decodeInstruction(setAuthority(type, next));
      assert.equal(decoded?.name, 'setAuthority');
      assert.equal(decoded?.data.authorityType, name);
      assert.equal(decoded?.data.newAuthority, next.toBase58());
      assert.equal(decoded?.unreadBytes, 0);
    });

    test(`${name}: removing the authority reads as null`, () => {
      const decoded = parser.decodeInstruction(setAuthority(type, null));
      assert.equal(decoded?.data.authorityType, name);
      assert.equal(decoded?.data.newAuthority, null);
      // spl-token pads a removed authority with 32 zero bytes.
      assert.equal(decoded?.unreadBytes, 0);
    });
  }

  const token2022Types = Object.values(AuthorityType).filter(
    (type): type is AuthorityType => typeof type === 'number' && type > AuthorityType.CloseAccount
  );

  test('the SDK has Token-2022 authority types that the IDL lacks', () => {
    assert.ok(token2022Types.length > 0);
  });

  for (const type of token2022Types) {
    test(`${AuthorityType[type]}: throws instead of guessing`, () => {
      assert.throws(
        () => parser.decodeInstruction(setAuthority(type, next)),
        new RegExp(`unknown value ${type}`)
      );
    });
  }

  test('throws when the new authority is cut short', () => {
    const data = setAuthority(AuthorityType.MintTokens, next);
    for (let length = 1; length < data.length; length++) {
      assert.throws(() => parser.decodeInstruction(data.subarray(0, length)), /too short/);
    }
  });

  test('throws on an option flag the program rejects', () => {
    const data = Buffer.from(setAuthority(AuthorityType.MintTokens, next));
    data[2] = 2;
    assert.throws(() => parser.decodeInstruction(data), /flag/);
  });
});

describe('other token instructions', () => {
  test('InitializeMint reads the freeze authority', () => {
    for (const create of [createInitializeMintInstruction, createInitializeMint2Instruction]) {
      const withFreeze = parser.decodeInstruction(create(account, 6, owner, next).data);
      assert.equal(withFreeze?.data.decimals, 6);
      assert.equal(withFreeze?.data.mintAuthority, owner.toBase58());
      assert.equal(withFreeze?.data.freezeAuthority, next.toBase58());

      const without = parser.decodeInstruction(create(account, 6, owner, null).data);
      assert.equal(without?.data.freezeAuthority, null);
      assert.equal(without?.unreadBytes, 0);
    }
  });

  test('UiAmountToAmount reads the text, which has no length prefix', () => {
    const decoded = parser.decodeInstruction(
      createUiAmountToAmountInstruction(account, '12345.678', TOKEN_PROGRAM_ID).data
    );
    assert.equal(decoded?.data.uiAmount, '12345.678');
  });

  test('every argument of every instruction has a type the parser can read', () => {
    for (const instruction of tokenIdl.program.instructions) {
      // Zeros are a valid value of each type used here, and more than enough bytes.
      const data = Buffer.alloc(200);
      data[0] = instruction.arguments[0].defaultValue.number;
      const decoded = parser.decodeInstruction(data);
      assert.equal(decoded?.name, instruction.name);
      for (const argument of instruction.arguments) {
        assert.notEqual(decoded?.data[argument.name], undefined, argument.name);
      }
    }
  });

  test('counts bytes after the last argument', () => {
    const { data } = createTransferCheckedInstruction(account, next, account, owner, 5n, 9);
    const decoded = parser.decodeInstruction(Buffer.concat([data, Buffer.from([1, 2, 3])]));
    assert.equal(decoded?.data.amount, '5');
    assert.equal(decoded?.unreadBytes, 3);
  });

  test('a short amount throws', () => {
    const { data } = createTransferCheckedInstruction(account, next, account, owner, 5n, 9);
    for (let length = 1; length < data.length; length++) {
      assert.throws(() => parser.decodeInstruction(data.subarray(0, length)), /too short/);
    }
  });

  test('an unknown discriminator is not matched by position', () => {
    assert.equal(parser.decodeInstruction(Buffer.from([200])), null);
    assert.equal(parserFor(u8).decodeInstruction(Buffer.from([0, 7])), null);
  });
});

describe('types', () => {
  test('throws on a type it does not support', () => {
    const data = Buffer.alloc(40, 1);
    const unsupported = [
      { kind: 'mapTypeNode' },
      { kind: 'definedTypeLinkNode', name: 'missing' },
      { kind: 'numberTypeNode', format: 'shortU16' },
      { kind: 'arrayTypeNode', item: u8 },
      { kind: 'bytesTypeNode', size: { kind: 'mysteryNode' } },
      undefined,
    ];
    for (const type of unsupported) {
      assert.throws(() => parserFor(type).decodeInstruction(data), /not supported|not found/);
    }
  });

  test('throws on a count or size larger than the data', () => {
    const data = Buffer.from([1, 0xff, 0xff, 0xff, 0xff, 9]);
    const array = {
      kind: 'arrayTypeNode',
      item: { kind: 'structTypeNode', fields: [] },
      count: { kind: 'prefixedCountNode', prefix: u32 },
    };
    const bytes = { kind: 'bytesTypeNode', size: { kind: 'prefixedSizeNode', prefix: u32 } };
    assert.throws(() => parserFor(array).decodeInstruction(data), /too short/);
    assert.throws(() => parserFor(bytes).decodeInstruction(data), /too short/);
  });

  test('reads signed, large and big-endian numbers', () => {
    const read = (format: string, endian: string, ...bytes: number[]) =>
      parserFor({ kind: 'numberTypeNode', format, endian }).decodeInstruction(
        Buffer.from([1, ...bytes])
      )?.data.value;
    assert.equal(read('u16', 'be', 1, 2), 258);
    assert.equal(read('u16', 'le', 1, 2), 513);
    assert.equal(read('i64', 'le', ...Array(8).fill(255)), '-1');
    assert.equal(read('u128', 'le', ...Array(16).fill(255)), (2n ** 128n - 1n).toString());
  });

  test('reads enum variants that carry fields', () => {
    const definedTypes = [
      {
        name: 'fee',
        type: {
          kind: 'enumTypeNode',
          size: u8,
          variants: [
            { kind: 'enumEmptyVariantTypeNode', name: 'none' },
            {
              kind: 'enumStructVariantTypeNode',
              name: 'flat',
              struct: { kind: 'structTypeNode', fields: [{ name: 'amount', type: u32 }] },
            },
            {
              kind: 'enumTupleVariantTypeNode',
              name: 'pair',
              tuple: { kind: 'tupleTypeNode', items: [u8, u8] },
            },
          ],
        },
      },
    ];
    const read = (...bytes: number[]) =>
      parserFor({ kind: 'definedTypeLinkNode', name: 'fee' }, definedTypes).decodeInstruction(
        Buffer.from([1, ...bytes])
      )?.data.value;
    assert.equal(read(0), 'None');
    assert.deepEqual(read(1, 7, 0, 0, 0), { Flat: { amount: 7 } });
    assert.deepEqual(read(2, 3, 4), { Pair: [3, 4] });
  });
});
