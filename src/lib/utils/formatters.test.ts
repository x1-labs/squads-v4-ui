import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import anchor from '@coral-xyz/anchor';
import { Keypair } from '@solana/web3.js';
import { formatInstructionValue, formatNativeAmount, formatTokenAmount } from './formatters.ts';

// Node 22 does not find `BN` as a named export of this CommonJS package.
const { BN, BorshInstructionCoder } = anchor;

describe('formatNativeAmount', () => {
  test('shows every digit', () => {
    assert.equal(formatNativeAmount(1_000_000n, 'XNT'), '0.001 XNT');
    assert.equal(formatNativeAmount(9_000_000n, 'XNT'), '0.009 XNT');
    assert.equal(formatNativeAmount(1n, 'SOL'), '0.000000001 SOL');
    assert.equal(formatNativeAmount(1_234_567_890_123n, 'XNT'), '1,234.567890123 XNT');
  });

  test('drops zeros that carry no value', () => {
    assert.equal(formatNativeAmount(1_500_000_000n, 'XNT'), '1.5 XNT');
    assert.equal(formatNativeAmount('2000000000', 'XNT'), '2 XNT');
    assert.equal(formatNativeAmount(null, 'XNT'), '0 XNT');
  });
});

describe('formatTokenAmount', () => {
  test('is exact for a mint with many decimals', () => {
    assert.equal(formatTokenAmount(1n, 23), `0.${'0'.repeat(22)}1`);
    assert.equal(formatTokenAmount(10n ** 23n, 23), '1');
  });
});

describe('formatInstructionValue', () => {
  const amount = 0x100000000000n;
  const key = Keypair.generate().publicKey;

  test('a Squads spending limit shows its amount as decimal', () => {
    const idl = JSON.parse(
      readFileSync(new URL('../idls/squads-v4.json', import.meta.url), 'utf8')
    );
    const coder = new BorshInstructionCoder(idl);
    const data = coder.encode('multisig_add_spending_limit', {
      args: {
        create_key: key,
        vault_index: 0,
        mint: key,
        amount: new BN(amount.toString()),
        period: { Day: {} },
        members: [key],
        destinations: [],
        memo: null,
      },
    });
    const decoded = coder.decode(data)?.data as { args: unknown };
    const shown = JSON.parse(formatInstructionValue(decoded.args, 'args'));
    assert.equal(shown.amount, '17592186044416');
    assert.equal(shown.create_key, key.toBase58());
    assert.deepEqual(shown.members, [key.toBase58()]);
    assert.equal(shown.memo, null);
  });

  test('a BN or bigint is decimal at every depth', () => {
    for (const value of [new BN(amount.toString()), amount]) {
      assert.equal(formatInstructionValue(value), '17,592,186,044,416');
      for (const nested of [
        [value],
        { a: value },
        { a: [{ b: value }] },
        [[1], [2], [3], [value]],
      ]) {
        const text = formatInstructionValue(nested);
        assert.match(text, /"17592186044416"/);
        assert.doesNotMatch(text, /100000000000/);
      }
    }
    assert.equal(formatInstructionValue(new BN(-5)), '-5');
    assert.match(formatInstructionValue({ a: new BN(-5) }), /"-5"/);
  });

  test('bytes are hex, not text the sender can choose', () => {
    const bytes = Buffer.from('safe');
    assert.equal(formatInstructionValue(bytes), '0x73616665');
    assert.match(formatInstructionValue({ a: new Uint8Array(bytes) }), /"0x73616665"/);
  });

  test('public keys, numbers and text', () => {
    assert.equal(formatInstructionValue(key), key.toBase58());
    assert.equal(formatInstructionValue(1234567), '1,234,567');
    assert.equal(formatInstructionValue('text'), 'text');
    assert.equal(formatInstructionValue(true), 'true');
    assert.equal(formatInstructionValue(null), 'null');
  });
});
