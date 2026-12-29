import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair } from '@solana/web3.js';
import {
  changesAccount,
  delegatedBalance,
  describeLockup,
  formatLockupTime,
  priorFunding,
  readInitializeStake,
} from './stakeInstructions.ts';

const SYSTEM = '11111111111111111111111111111111';
const STAKE_PROGRAM = 'Stake11111111111111111111111111111111111111';
const key = () => Keypair.generate().publicKey.toBase58();
const VAULT = key();
const ATTACKER = key();
const STAKE = key();

/** An instruction in the form that the decoder returns. */
function ix(programId: string, instructionName: string, accounts: string[], args: any = {}) {
  return {
    programId,
    programName: '',
    instructionName,
    args,
    accounts: accounts.map((pubkey) => ({ pubkey, isSigner: pubkey === VAULT, isWritable: true })),
  };
}
const transfer = (from: string, to: string, lamports: string) =>
  ix(SYSTEM, 'Transfer', [from, to], { lamports });
const allocate = ix(SYSTEM, 'Allocate', [STAKE, VAULT], { space: '1' });
const initialize = (authorized: any, lockup: any) =>
  ix(STAKE_PROGRAM, 'Initialize', [STAKE, key()], { authorized, lockup });
const NO_LOCKUP = { unixTimestamp: '0', epoch: '0', custodian: VAULT };

describe('priorFunding', () => {
  test('counts a transfer to the account, as the app proposes it', () => {
    assert.deepEqual(priorFunding(STAKE, [transfer(VAULT, STAKE, '5000'), allocate]), {
      funders: [VAULT],
      lamports: 5000n,
    });
  });

  test('counts the account creation that older proposals use', () => {
    for (const name of ['Create Account', 'Create Account With Seed']) {
      const create = ix(SYSTEM, name, [VAULT, STAKE], { lamports: '7000', owner: STAKE_PROGRAM });
      assert.deepEqual(priorFunding(STAKE, [create]), { funders: [VAULT], lamports: 7000n });
    }
  });

  test('adds up several funders and lists each one once', () => {
    const prior = [
      transfer(VAULT, STAKE, '1'),
      transfer(ATTACKER, STAKE, '2'),
      transfer(VAULT, STAKE, '4'),
      transfer(VAULT, ATTACKER, '8'),
    ];
    assert.deepEqual(priorFunding(STAKE, prior), { funders: [VAULT, ATTACKER], lamports: 7n });
  });

  test('ignores a token transfer and an empty list', () => {
    const token = ix(key(), 'Transfer', [VAULT, key(), VAULT], { lamports: '5' });
    assert.deepEqual(priorFunding(STAKE, [token]), { funders: [], lamports: 0n });
    assert.deepEqual(priorFunding(STAKE, undefined), { funders: [], lamports: 0n });
  });

  test('gives no total when another instruction can change the balance', () => {
    const split = ix(STAKE_PROGRAM, 'Split', [key(), STAKE, VAULT], { lamports: '5' });
    const unknown = ix(SYSTEM, 'Unknown System Instruction', [VAULT, key(), STAKE]);
    for (const other of [split, unknown, ix(key(), 'Anything', [STAKE])]) {
      assert.deepEqual(priorFunding(STAKE, [transfer(VAULT, STAKE, '1'), other]), {
        funders: [VAULT],
        lamports: null,
      });
    }
  });

  test('gives no total when a transfer amount cannot be read', () => {
    const prior = [ix(SYSTEM, 'Transfer', [VAULT, STAKE])];
    assert.deepEqual(priorFunding(STAKE, prior), { funders: [VAULT], lamports: null });
  });
});

describe('delegatedBalance', () => {
  const none = priorFunding(STAKE, []);
  const paid = priorFunding(STAKE, [transfer(VAULT, STAKE, '5000'), allocate]);
  const amount = (lamports: bigint) => ({ known: true, lamports });
  const unknown = (reason: string) => ({ known: false, reason });

  test('a new account gets what the proposal pays in', () => {
    assert.deepEqual(delegatedBalance(null, paid, false), amount(5000n));
  });

  test('adds lamports that somebody already sent to the new address', () => {
    assert.deepEqual(delegatedBalance(650n, paid, false), amount(5650n));
  });

  test('an existing account delegates its balance', () => {
    assert.deepEqual(delegatedBalance(7000n, none, false), amount(7000n));
    assert.deepEqual(delegatedBalance(7000n, none, true), amount(7000n));
  });

  test('does not count the payment twice after execution', () => {
    assert.deepEqual(delegatedBalance(5000n, paid, true), amount(5000n));
    assert.deepEqual(delegatedBalance(null, paid, true), amount(5000n));
  });

  test('says why the amount is not known', () => {
    assert.deepEqual(delegatedBalance(undefined, none, false), unknown('unread'));
    assert.deepEqual(delegatedBalance(undefined, paid, false), unknown('unread'));
    assert.deepEqual(delegatedBalance(null, none, false), unknown('missing'));
    const changed = { funders: [], lamports: null };
    assert.deepEqual(delegatedBalance(5n, changed, false), unknown('changed'));
  });
});

describe('changesAccount', () => {
  test('is true only when an earlier instruction writes to the account', () => {
    assert.equal(changesAccount(STAKE, [transfer(VAULT, STAKE, '1')]), true);
    assert.equal(changesAccount(STAKE, [transfer(VAULT, ATTACKER, '1')]), false);
    const readOnly = ix(key(), 'Read', [STAKE]);
    readOnly.accounts[0].isWritable = false;
    assert.equal(changesAccount(STAKE, [readOnly]), false);
    assert.equal(changesAccount(STAKE, undefined), false);
  });
});

describe('readInitializeStake', () => {
  const funded = [transfer(VAULT, STAKE, '5000'), allocate];

  test('a proposal from the app has no warnings', () => {
    const own = initialize({ staker: VAULT, withdrawer: VAULT }, NO_LOCKUP);
    assert.deepEqual(readInitializeStake(own, funded), {
      stakeAccount: STAKE,
      staker: VAULT,
      withdrawer: VAULT,
      funders: [VAULT],
      withdrawerFunds: true,
      lockup: null,
    });
  });

  test('flags a withdrawer that does not fund the stake, also when it is the staker', () => {
    for (const staker of [ATTACKER, VAULT]) {
      const bad = initialize({ staker, withdrawer: ATTACKER }, NO_LOCKUP);
      assert.equal(readInitializeStake(bad, funded).withdrawerFunds, false);
    }
  });

  test('flags a withdrawer that is only one of the funders', () => {
    const prior = [transfer(ATTACKER, STAKE, '1'), ...funded];
    const bad = initialize({ staker: VAULT, withdrawer: ATTACKER }, NO_LOCKUP);
    assert.equal(readInitializeStake(bad, prior).withdrawerFunds, false);
  });

  test('does not guess when the proposal does not show who funds the stake', () => {
    const own = initialize({ staker: VAULT, withdrawer: VAULT }, NO_LOCKUP);
    const result = readInitializeStake(own, []);
    assert.deepEqual(result.funders, []);
    assert.equal(result.withdrawerFunds, null);
  });

  test('reports a lockup with a time or an epoch', () => {
    const authorized = { staker: VAULT, withdrawer: VAULT };
    const byEpoch = { unixTimestamp: '0', epoch: '18446744073709551615', custodian: ATTACKER };
    assert.deepEqual(readInitializeStake(initialize(authorized, byEpoch), funded).lockup, {
      unixTimestamp: 0n,
      epoch: 18446744073709551615n,
      custodian: ATTACKER,
    });
    const byTime = { unixTimestamp: '1900000000', epoch: '0', custodian: null };
    assert.deepEqual(readInitializeStake(initialize(authorized, byTime), funded).lockup, {
      unixTimestamp: 1900000000n,
      epoch: 0n,
      custodian: null,
    });
  });

  test('says when the arguments could not be read', () => {
    const result = readInitializeStake(ix(STAKE_PROGRAM, 'Initialize', [STAKE]), funded);
    assert.equal(result.staker, undefined);
    assert.equal(result.withdrawer, undefined);
    assert.equal(result.withdrawerFunds, null);
    assert.equal(result.lockup, undefined);
  });

  test('a custodian that is not an address is no custodian', () => {
    const authorized = { staker: VAULT, withdrawer: VAULT };
    const custodianOf = (custodian: unknown) =>
      readInitializeStake(
        initialize(authorized, { unixTimestamp: '1900000000', epoch: '0', custodian }),
        funded
      ).lockup?.custodian;
    assert.equal(custodianOf('None'), null);
    assert.equal(custodianOf(null), null);
    assert.equal(custodianOf(ATTACKER), ATTACKER);
  });
});

describe('lockup text', () => {
  test('formats the time in UTC', () => {
    assert.equal(formatLockupTime(1_900_000_000n), '2030-03-17 17:46 UTC');
  });

  test('a time that no date can show does not throw', () => {
    assert.equal(
      formatLockupTime(9_223_372_036_854_775_807n),
      'after the year 9999 (unix time 9223372036854775807)'
    );
  });

  test('names each part that is set', () => {
    const custodian = ATTACKER;
    assert.equal(describeLockup({ unixTimestamp: 0n, epoch: 1500n, custodian }), 'epoch 1500');
    assert.equal(
      describeLockup({ unixTimestamp: 1_900_000_000n, epoch: 0n, custodian }),
      '2030-03-17 17:46 UTC'
    );
    assert.equal(
      describeLockup({ unixTimestamp: 1_900_000_000, epoch: 0, custodian }),
      '2030-03-17 17:46 UTC'
    );
    assert.equal(
      describeLockup({ unixTimestamp: 1_900_000_000n, epoch: 1500n, custodian }),
      '2030-03-17 17:46 UTC and epoch 1500'
    );
  });
});
