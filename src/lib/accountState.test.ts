import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, SystemProgram } from '@solana/web3.js';
import type { Connection } from '@solana/web3.js';
import { explainNull, isInitializedAccount } from './accountState.ts';

const program = Keypair.generate().publicKey;
const address = Keypair.generate().publicKey;
const account = (owner = program, size = 8) => ({ owner, data: Buffer.alloc(size) });

const connectionReturning = (read: () => Promise<unknown>) =>
  ({ getAccountInfo: read }) as unknown as Connection;

describe('isInitializedAccount', () => {
  test('lamports sent to an address do not make the account exist', () => {
    assert.equal(isInitializedAccount(null), false);
    assert.equal(isInitializedAccount(account(SystemProgram.programId, 0)), false);
  });

  test('an account owned by a program, or one that holds data, exists', () => {
    assert.equal(isInitializedAccount(account(program, 0)), true);
    assert.equal(isInitializedAccount(account(program, 122)), true);
    assert.equal(isInitializedAccount(account(SystemProgram.programId, 80)), true);
  });
});

describe('explainNull', () => {
  test('passes a value through without another read', async () => {
    const connection = connectionReturning(() => assert.fail('should not read'));
    assert.deepEqual(await explainNull('record', connection, address), {
      ok: true,
      value: 'record',
    });
  });

  test('null means missing only when the chain confirms it', async () => {
    const absent = connectionReturning(async () => null);
    assert.deepEqual(await explainNull(null, absent, address), { ok: true, value: null });
    const prefunded = connectionReturning(async () => account(SystemProgram.programId, 0));
    assert.deepEqual(await explainNull(null, prefunded, address), { ok: true, value: null });
  });

  test('an undecodable account and a failed read are both failures', async () => {
    const undecodable = connectionReturning(async () => account());
    assert.deepEqual(await explainNull(null, undecodable, address), { ok: false });
    const down = connectionReturning(async () => {
      throw new Error('503');
    });
    assert.deepEqual(await explainNull(null, down, address), { ok: false });
  });
});
