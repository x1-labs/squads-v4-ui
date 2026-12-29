import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Authorized,
  Lockup,
  PublicKey,
  STAKE_CONFIG_ID,
  SYSVAR_CLOCK_PUBKEY,
  SYSVAR_RENT_PUBKEY,
  StakeAuthorizationLayout,
  StakeProgram,
} from '@solana/web3.js';
import { STAKE_PROGRAM, STAKE_WITHDRAWER_WARNING, formatUnlockDate } from './stake.ts';
import {
  ACCOUNT_ROLES_WARNING,
  UNREADABLE_WARNING,
  decodeNative,
  trailingBytesWarning,
} from './decode.ts';
import { decodeIx, i64, key, meta, seedBytes, u32, u64 } from './testHelpers.ts';

const stake = key();
const vault = key();
const next = key();
const custodian = key();

/** 2050-01-01 00:00:00 UTC */
const DATE_2050 = 2_524_608_000;

const names = (decoded: ReturnType<typeof decodeIx>) => decoded.accounts.map((a) => a.name);

describe('formatUnlockDate', () => {
  test('shows the date in UTC', () => {
    assert.equal(formatUnlockDate(BigInt(DATE_2050)), '2050-01-01 00:00:00 UTC');
  });

  test('handles dates that Date cannot hold', () => {
    assert.equal(formatUnlockDate(253_402_300_800n), '10000-01-01 00:00:00 UTC');
    assert.match(formatUnlockDate((1n << 63n) - 1n), /^after the year 275,000/);
  });
});

describe('stake Initialize', () => {
  const initialize = (lockup: Lockup) =>
    StakeProgram.initialize({
      stakePubkey: stake,
      authorized: new Authorized(vault, next),
      lockup,
    });

  test('no lockup gives no warning', () => {
    const decoded = decodeIx(STAKE_PROGRAM, initialize(new Lockup(0, 0, PublicKey.default)));
    assert.equal(decoded.instructionName, 'Initialize');
    assert.deepEqual(decoded.args, {
      authorized: { staker: vault.toBase58(), withdrawer: next.toBase58() },
      lockup: { unlockDate: 'None', unixTimestamp: '0', epoch: '0', custodian: null },
    });
    assert.equal(decoded.warnings, undefined);
    assert.deepEqual(names(decoded), ['Stake Account', 'Rent Sysvar']);
  });

  test('a lockup shows the date, the epoch and the custodian', () => {
    const decoded = decodeIx(STAKE_PROGRAM, initialize(new Lockup(DATE_2050, 900, custodian)));
    assert.deepEqual(decoded.args.lockup, {
      unlockDate: '2050-01-01 00:00:00 UTC',
      unixTimestamp: String(DATE_2050),
      epoch: '900',
      custodian: custodian.toBase58(),
    });
    assert.deepEqual(decoded.warnings, [
      'This locks the stake until 2050-01-01 00:00:00 UTC or epoch 900, whichever is later. ' +
        'Until then, nothing can be withdrawn and the lockup cannot be changed without the ' +
        `custodian: ${custodian.toBase58()}.`,
    ]);
  });

  test('a lockup without a custodian says that nobody can lift it', () => {
    const decoded = decodeIx(STAKE_PROGRAM, initialize(new Lockup(0, 900, PublicKey.default)));
    assert.deepEqual(decoded.warnings, [
      'This locks the stake until epoch 900. There is no custodian, so nobody can unlock it earlier.',
    ]);
  });
});

describe('stake Authorize', () => {
  const authorize = (type = StakeAuthorizationLayout.Withdrawer, custodianPubkey?: PublicKey) =>
    StakeProgram.authorize({
      stakePubkey: stake,
      authorizedPubkey: vault,
      newAuthorizedPubkey: next,
      stakeAuthorizationType: type,
      custodianPubkey,
    }).instructions[0];

  test('account 3 is the lockup custodian, not the new authority', () => {
    const ix = authorize(StakeAuthorizationLayout.Withdrawer, custodian);
    ix.keys.push(meta(key()));
    const decoded = decodeIx(STAKE_PROGRAM, ix);
    assert.deepEqual(names(decoded), [
      'Stake Account',
      'Clock Sysvar',
      'Stake Or Withdraw Authority',
      'Lockup Custodian',
      'Unexpected Account',
    ]);
    assert.equal(decoded.args.newAuthority, next.toBase58());
    assert.equal(decoded.args.authorizeType, 'Withdrawer');
    assert.deepEqual(decoded.warnings, [STAKE_WITHDRAWER_WARNING]);
  });

  test('a staker change has no warning, an unknown type does', () => {
    const staker = decodeIx(STAKE_PROGRAM, authorize(StakeAuthorizationLayout.Staker));
    assert.equal(staker.args.authorizeType, 'Staker');
    assert.equal(staker.warnings, undefined);
    const unknown = decodeIx(STAKE_PROGRAM, authorize({ index: 2 }));
    assert.equal(unknown.args.authorizeType, 'Unknown (2)');
    assert.ok(unknown.warnings?.includes(UNREADABLE_WARNING));
  });

  test('AuthorizeWithSeed labels', () => {
    const ix = StakeProgram.authorizeWithSeed({
      stakePubkey: stake,
      authorityBase: vault,
      authoritySeed: 'seed',
      authorityOwner: custodian,
      newAuthorizedPubkey: next,
      stakeAuthorizationType: StakeAuthorizationLayout.Staker,
      custodianPubkey: custodian,
    }).instructions[0];
    const decoded = decodeIx(STAKE_PROGRAM, ix);
    assert.deepEqual(names(decoded), [
      'Stake Account',
      'Authority Base',
      'Clock Sysvar',
      'Lockup Custodian',
    ]);
    assert.deepEqual(decoded.args, {
      newAuthority: next.toBase58(),
      authorizeType: 'Staker',
      authorityBase: vault.toBase58(),
      authorityOwner: custodian.toBase58(),
      authoritySeed: 'seed',
    });
  });

  // web3.js has no builder for the checked variants. Layouts: `StakeInstruction` in
  // solana-stake-interface 4.3.0. Account order: `process_authorize_checked` in
  // solana-program/stake, which takes the accounts with or without the clock.
  test('AuthorizeChecked finds the new authority with and without the clock', () => {
    const data = Buffer.concat([u32(10), u32(1)]);
    const withClock = decodeIx(STAKE_PROGRAM, {
      data,
      keys: [meta(stake), meta(SYSVAR_CLOCK_PUBKEY), meta(vault, true), meta(next, true)],
    });
    assert.equal(withClock.args.newAuthority, next.toBase58());
    assert.equal(withClock.accounts[3].name, 'New Authority');

    const withoutClock = decodeIx(STAKE_PROGRAM, {
      data,
      keys: [meta(stake), meta(vault, true), meta(next, true), meta(custodian)],
    });
    assert.equal(withoutClock.args.newAuthority, next.toBase58());
    assert.deepEqual(names(withoutClock), [
      'Stake Account',
      'Stake Or Withdraw Authority',
      'New Authority',
      'Lockup Custodian',
    ]);
    assert.deepEqual(withoutClock.warnings, [STAKE_WITHDRAWER_WARNING]);
  });

  test('roles are not claimed when the address in place of the clock could not be read', () => {
    const decoded = decodeNative(STAKE_PROGRAM, Buffer.concat([u32(10), u32(0)]), [
      meta(stake),
      { ...meta(key()), unresolved: 'The lookup table could not be loaded.' },
      meta(vault, true),
      meta(next, true),
    ]);
    assert.equal(decoded.args.newAuthority, undefined);
    assert.deepEqual(names(decoded), ['Account 1', 'Account 2', 'Account 3', 'Account 4']);
    assert.deepEqual(decoded.warnings, [ACCOUNT_ROLES_WARNING]);
  });

  test('AuthorizeCheckedWithSeed', () => {
    const decoded = decodeIx(STAKE_PROGRAM, {
      data: Buffer.concat([u32(11), u32(0), seedBytes('abc'), custodian.toBuffer()]),
      keys: [meta(stake), meta(vault, true), meta(SYSVAR_CLOCK_PUBKEY), meta(next, true)],
    });
    assert.deepEqual(decoded.args, {
      newAuthority: next.toBase58(),
      authorizeType: 'Staker',
      authorityBase: vault.toBase58(),
      authorityOwner: custodian.toBase58(),
      authoritySeed: 'abc',
    });
    assert.equal(decoded.accounts[3].name, 'New Authority');
  });

  test('InitializeChecked takes both authorities from the accounts', () => {
    const decoded = decodeIx(STAKE_PROGRAM, {
      data: u32(9),
      keys: [meta(stake), meta(SYSVAR_RENT_PUBKEY), meta(vault), meta(next, true)],
    });
    assert.deepEqual(decoded.args, {
      authorized: { staker: vault.toBase58(), withdrawer: next.toBase58() },
      lockup: { unlockDate: 'None', unixTimestamp: '0', epoch: '0', custodian: null },
    });
  });
});

// Layouts: `LockupArgs` and `LockupCheckedArgs` in solana-stake-interface 4.3.0, written by
// bincode: one byte says whether a field follows. web3.js has no builder for them.
describe('stake SetLockup', () => {
  const some = (value: Buffer) => Buffer.concat([Buffer.from([1]), value]);
  const none = Buffer.from([0]);
  const keys = [meta(stake), meta(vault, true)];

  test('shows all fields of a normal instruction', () => {
    const data = Buffer.concat([
      u32(6),
      some(i64(BigInt(DATE_2050))),
      some(u64(900n)),
      some(custodian.toBuffer()),
    ]);
    const decoded = decodeIx(STAKE_PROGRAM, { data, keys });
    assert.equal(decoded.instructionName, 'Set Lockup');
    assert.deepEqual(decoded.args, {
      lockup: {
        unlockDate: '2050-01-01 00:00:00 UTC',
        unixTimestamp: String(DATE_2050),
        epoch: '900',
        custodian: custodian.toBase58(),
      },
    });
    assert.equal(decoded.rawData, data.toString('hex'));
    assert.equal(decoded.warnings?.length, 1);
    assert.match(decoded.warnings![0], new RegExp(custodian.toBase58()));
  });

  // The condition that is left out stays in force, and can end later.
  test('fields that are left out are not changed', () => {
    const decoded = decodeIx(STAKE_PROGRAM, {
      data: Buffer.concat([u32(6), none, some(u64(900n)), none]),
      keys,
    });
    assert.deepEqual(decoded.args.lockup, {
      unlockDate: 'Not changed',
      epoch: '900',
      custodian: 'Not changed',
    });
    assert.deepEqual(decoded.warnings, [
      'This locks the stake until at least epoch 900. Until then, nothing can be withdrawn and ' +
        'the lockup cannot be changed without the current lockup custodian.',
    ]);
  });

  test('a new custodian alone gets a warning', () => {
    const decoded = decodeIx(STAKE_PROGRAM, {
      data: Buffer.concat([u32(6), none, none, some(custodian.toBuffer())]),
      keys,
    });
    assert.deepEqual(decoded.warnings, [
      `${custodian.toBase58()} becomes the lockup custodian. ` +
        'While the stake is locked, nothing can be withdrawn without this key.',
    ]);
  });

  test('SetLockupChecked shows the date and takes the custodian from account 2', () => {
    const data = Buffer.concat([u32(12), some(i64(BigInt(DATE_2050))), none]);
    const decoded = decodeIx(STAKE_PROGRAM, { data, keys: [...keys, meta(custodian, true)] });
    assert.equal(decoded.instructionName, 'Set Lockup Checked');
    assert.deepEqual(decoded.args.lockup, {
      unlockDate: '2050-01-01 00:00:00 UTC',
      unixTimestamp: String(DATE_2050),
      epoch: 'Not changed',
      custodian: custodian.toBase58(),
    });
    assert.equal(decoded.accounts[2].name, 'New Custodian');
    assert.match(decoded.warnings![0], /^This locks the stake until at least 2050-01-01/);

    const kept = decodeIx(STAKE_PROGRAM, { data, keys });
    assert.equal(kept.args.lockup.custodian, 'Not changed');
  });

  test('short or malformed data is not decoded', () => {
    const data = Buffer.concat([u32(6), some(i64(1n)), some(u64(2n)), some(custodian.toBuffer())]);
    for (let length = 0; length < data.length; length++) {
      const decoded = decodeIx(STAKE_PROGRAM, { data: data.subarray(0, length), keys });
      assert.deepEqual(decoded.args, {});
      assert.deepEqual(decoded.warnings, [UNREADABLE_WARNING]);
    }
    const badOption = decodeIx(STAKE_PROGRAM, {
      data: Buffer.concat([u32(6), Buffer.from([2, 0, 0])]),
      keys,
    });
    assert.deepEqual(badOption.warnings, [UNREADABLE_WARNING]);
  });
});

describe('other stake instructions', () => {
  test('Withdraw, Split, Delegate, Deactivate and Merge from web3.js', () => {
    const withdraw = decodeIx(
      STAKE_PROGRAM,
      StakeProgram.withdraw({
        stakePubkey: stake,
        authorizedPubkey: vault,
        toPubkey: next,
        lamports: 42,
        custodianPubkey: custodian,
      }).instructions[0]
    );
    assert.equal(withdraw.instructionName, 'Withdraw');
    assert.deepEqual(withdraw.args, { lamports: '42' });
    assert.deepEqual(names(withdraw).slice(4), ['Withdraw Authority', 'Lockup Custodian']);

    const split = decodeIx(
      STAKE_PROGRAM,
      StakeProgram.split(
        { stakePubkey: stake, authorizedPubkey: vault, splitStakePubkey: next, lamports: 43 },
        0
      ).instructions.at(-1)!
    );
    assert.equal(split.instructionName, 'Split');
    assert.deepEqual(split.args, { lamports: '43' });

    const delegate = decodeIx(
      STAKE_PROGRAM,
      StakeProgram.delegate({ stakePubkey: stake, authorizedPubkey: vault, votePubkey: next })
        .instructions[0]
    );
    assert.equal(delegate.instructionName, 'Delegate Stake');
    assert.equal(delegate.args.voteAccount, next.toBase58());
    assert.equal(delegate.accounts[4].pubkey, STAKE_CONFIG_ID.toBase58());
    assert.deepEqual(names(delegate).slice(4), ['Unused Account', 'Stake Authority']);

    const deactivate = decodeIx(
      STAKE_PROGRAM,
      StakeProgram.deactivate({ stakePubkey: stake, authorizedPubkey: vault }).instructions[0]
    );
    assert.equal(deactivate.instructionName, 'Deactivate');
    assert.deepEqual(deactivate.args, { stakeAccount: stake.toBase58() });

    const merge = decodeIx(
      STAKE_PROGRAM,
      StakeProgram.merge({ stakePubkey: stake, sourceStakePubKey: next, authorizedPubkey: vault })
        .instructions[0]
    );
    assert.equal(merge.instructionName, 'Merge');
    for (const decoded of [withdraw, split, delegate, deactivate, merge]) {
      assert.equal(decoded.warnings, undefined);
    }
  });

  test('MoveStake and MoveLamports show the amount', () => {
    for (const [tag, name] of [
      [16, 'Move Stake'],
      [17, 'Move Lamports'],
    ] as const) {
      const decoded = decodeIx(STAKE_PROGRAM, {
        data: Buffer.concat([u32(tag), u64(7n), Buffer.alloc(3)]),
        keys: [meta(stake), meta(next), meta(vault, true)],
      });
      assert.equal(decoded.instructionName, name);
      assert.deepEqual(decoded.args, { lamports: '7' });
      assert.deepEqual(decoded.warnings, [trailingBytesWarning(3)]);
    }
  });
});
