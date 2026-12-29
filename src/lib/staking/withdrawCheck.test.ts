import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkWithdrawAmount,
  closesAccount,
  fetchExactLamports,
  lamportsToInput,
  toLamports,
} from './withdrawCheck.ts';

// Values seen on X1: the reserve stored in the account and the lower one that applies now.
const STORED = 2_282_880n;
const CURRENT = 1_666_240n;
const BALANCE = 5_002_282_880n;
const check = (amount: bigint, balance: bigint | null = BALANCE) =>
  checkWithdrawAmount({ amount, balance, reserves: [STORED, CURRENT] });

describe('checkWithdrawAmount', () => {
  test('the exact balance closes the account', () => {
    assert.deepEqual(check(BALANCE), { outcome: 'closes', remaining: 0n });
  });

  test('one extra lamport makes the close fail', () => {
    assert.deepEqual(check(BALANCE, BALANCE + 1n), { outcome: 'fails', remaining: 1n });
    assert.deepEqual(check(BALANCE, BALANCE + CURRENT - 1n), {
      outcome: 'fails',
      remaining: CURRENT - 1n,
    });
  });

  test('is not certain between the two reserves', () => {
    assert.equal(check(BALANCE, BALANCE + CURRENT).outcome, 'mayFail');
    assert.equal(check(BALANCE, BALANCE + STORED - 1n).outcome, 'mayFail');
  });

  test('a withdrawal that leaves the reserve still works when the balance rises', () => {
    assert.equal(check(BALANCE - STORED).outcome, 'partial');
    assert.equal(check(BALANCE - STORED, BALANCE + 1n).outcome, 'partial');
    assert.equal(check(BALANCE, BALANCE + STORED).outcome, 'partial');
  });

  test('more than the balance fails', () => {
    assert.deepEqual(check(BALANCE + 1n), { outcome: 'tooMuch', remaining: -1n });
  });

  test('a missing account is reported', () => {
    assert.deepEqual(check(BALANCE, null), { outcome: 'missing', remaining: 0n });
    assert.deepEqual(check(BALANCE, 0n), { outcome: 'missing', remaining: 0n });
  });
});

describe('closesAccount', () => {
  const balance = 5_000_000_000n;

  test('an amount that leaves the reserve does not close the account', () => {
    assert.equal(closesAccount(balance - 2_282_880n, balance, 2_282_880n), false);
    assert.equal(closesAccount(1n, balance, 2_282_880n), false);
    // Also when the reserve is very small.
    assert.equal(closesAccount(balance - 200_000n, balance, 200_000n), false);
  });

  test('an amount that leaves less than the reserve can only close it', () => {
    assert.equal(closesAccount(balance, balance, 2_282_880n), true);
    assert.equal(closesAccount(balance - 1n, balance, 2_282_880n), true);
    assert.equal(closesAccount(balance - 2_282_879n, balance, 2_282_880n), true);
  });
});

describe('fetchExactLamports', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });
  const respond = (text: string) => {
    globalThis.fetch = (async () => ({ text: async () => text })) as unknown as typeof fetch;
  };

  test('keeps every digit above 2^53', async () => {
    respond('{"result":{"value":{"data":["","base64"],"lamports":20000000002282881}}}');
    assert.equal(await fetchExactLamports('http://rpc.test', 'x'), 20_000_000_002_282_881n);
  });

  test('a missing account is null', async () => {
    respond('{"result":{"context":{"slot":1},"value":null}}');
    assert.equal(await fetchExactLamports('http://rpc.test', 'x'), null);
  });

  test('an RPC error is an error, not a missing account', async () => {
    respond('{"error":{"code":429,"message":"Too many requests"}}');
    await assert.rejects(fetchExactLamports('http://rpc.test', 'x'), /balance/);
  });
});

describe('amount input', () => {
  test('converts typed amounts without float errors', () => {
    assert.equal(toLamports('8.2'), 8_200_000_000n);
    assert.equal(toLamports('20000000.002282881'), 20_000_000_002_282_881n);
    assert.equal(toLamports('.5'), 500_000_000n);
    assert.equal(toLamports('3.'), 3_000_000_000n);
    assert.equal(toLamports('1.9999999999'), 1_999_999_999n);
    assert.equal(toLamports('1e3'), 1_000_000_000_000n);
  });

  test('rejects text that is not an amount', () => {
    for (const text of ['', '.', 'abc', '-1', 'Infinity']) assert.equal(toLamports(text), null);
  });

  test('round trips through the input', () => {
    for (const lamports of [1n, BALANCE, BALANCE - STORED, 20_000_000_002_282_881n]) {
      assert.equal(toLamports(lamportsToInput(lamports)), lamports);
    }
    assert.equal(lamportsToInput(5_000_000_000n), '5');
  });
});
