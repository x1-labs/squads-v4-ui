import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SYSVAR_CLOCK_PUBKEY,
  VoteAuthorizationLayout,
  VoteInit,
  VoteProgram,
} from '@solana/web3.js';
import { VOTE_PROGRAM, VOTE_ROLE_WARNING, VOTE_WITHDRAWER_WARNING } from './vote.ts';
import {
  ACCOUNT_ROLES_WARNING,
  UNREADABLE_WARNING,
  decodeNative,
  trailingBytesWarning,
} from './decode.ts';
import { decodeIx, key, meta, seedBytes, u32 } from './testHelpers.ts';

const vote = key();
const vault = key();
const next = key();
const decoy = key();

const authorize = (type = VoteAuthorizationLayout.Withdrawer) =>
  VoteProgram.authorize({
    votePubkey: vote,
    authorizedPubkey: vault,
    newAuthorizedPubkey: next,
    voteAuthorizationType: type,
  }).instructions[0];

const names = (decoded: ReturnType<typeof decodeIx>) => decoded.accounts.map((a) => a.name);

describe('vote Authorize', () => {
  test('type 0 is the voter', () => {
    const decoded = decodeIx(VOTE_PROGRAM, authorize(VoteAuthorizationLayout.Voter));
    assert.equal(decoded.instructionName, 'authorize');
    assert.equal(decoded.instructionTitle, 'Authorize');
    assert.deepEqual(decoded.args, {
      authorityType: 'Voter',
      newAuthority: next.toBase58(),
      voteAccount: vote.toBase58(),
      authority: vault.toBase58(),
    });
    assert.equal(decoded.warnings, undefined);
  });

  test('type 1 is the withdrawer and gets a warning', () => {
    const decoded = decodeIx(VOTE_PROGRAM, authorize());
    assert.equal(decoded.args.authorityType, 'Withdrawer');
    assert.deepEqual(decoded.warnings, [VOTE_WITHDRAWER_WARNING]);
  });

  test('any other type is unknown', () => {
    // 256 checks that all four bytes of the type are read.
    for (const type of [2, 256]) {
      const decoded = decodeIx(VOTE_PROGRAM, authorize({ index: type }));
      assert.equal(decoded.args.authorityType, `Unknown (${type})`);
      assert.equal(decoded.args.newAuthority, next.toBase58());
      assert.deepEqual(decoded.warnings, [VOTE_ROLE_WARNING, UNREADABLE_WARNING]);
    }
  });

  test('a fourth account is not the new authority', () => {
    const ix = authorize();
    ix.keys.push(meta(decoy));
    const decoded = decodeIx(VOTE_PROGRAM, ix);
    assert.deepEqual(names(decoded), [
      'Vote Account',
      'Clock Sysvar',
      'Vote Or Withdraw Authority',
      'Unexpected Account',
    ]);
    assert.equal(decoded.args.newAuthority, next.toBase58());
  });

  test('roles are not claimed when the clock is not in its place', () => {
    const ix = authorize();
    ix.keys[1] = meta(decoy);
    const decoded = decodeIx(VOTE_PROGRAM, ix);
    assert.deepEqual(names(decoded), ['Account 1', 'Account 2', 'Account 3']);
    assert.ok(decoded.warnings?.includes(ACCOUNT_ROLES_WARNING));
    assert.equal(decoded.args.authority, undefined);
    assert.equal(decoded.args.newAuthority, next.toBase58());
  });
});

test('an unreadable clock address does not move the roles of the vote program', () => {
  const { data, keys } = authorize();
  const decoded = decodeNative(VOTE_PROGRAM, data, [
    keys[0],
    { ...keys[1], pubkey: decoy, unresolved: 'The lookup table could not be loaded.' },
    keys[2],
  ]);
  assert.equal(decoded.args.authority, vault.toBase58());
  assert.deepEqual(decoded.warnings, [VOTE_WITHDRAWER_WARNING]);
});

describe('vote Withdraw', () => {
  const withdraw = (lamports: number) =>
    VoteProgram.withdraw({
      votePubkey: vote,
      authorizedWithdrawerPubkey: vault,
      lamports,
      toPubkey: next,
    }).instructions[0];

  test('reads the amount', () => {
    const decoded = decodeIx(VOTE_PROGRAM, withdraw(1_234_567_890));
    assert.equal(decoded.instructionName, 'withdraw');
    assert.deepEqual(decoded.args, {
      lamports: '1234567890',
      voteAccount: vote.toBase58(),
      destination: next.toBase58(),
      withdrawAuthority: vault.toBase58(),
    });
    assert.equal(decoded.warnings, undefined);
  });

  test('extra bytes do not change the amount and get a warning', () => {
    const lamports = 2 * 2 ** 40 + 60;
    const ix = withdraw(lamports);
    ix.data = Buffer.concat([ix.data, Buffer.alloc(1)]);
    const decoded = decodeIx(VOTE_PROGRAM, ix);
    assert.equal(decoded.args.lamports, String(lamports));
    assert.deepEqual(decoded.warnings, [trailingBytesWarning(1)]);
  });

  test('short data is not decoded', () => {
    const { data, keys } = withdraw(5);
    for (let length = 0; length < data.length; length++) {
      const decoded = decodeIx(VOTE_PROGRAM, { data: data.subarray(0, length), keys });
      assert.deepEqual(decoded.args, {});
      assert.deepEqual(decoded.warnings, [UNREADABLE_WARNING]);
    }
  });
});

describe('vote authority changes with a seed or a second signature', () => {
  const withSeed = VoteProgram.authorizeWithSeed({
    currentAuthorityDerivedKeyBasePubkey: vault,
    currentAuthorityDerivedKeyOwnerPubkey: decoy,
    currentAuthorityDerivedKeySeed: 'vote-authority',
    newAuthorizedPubkey: next,
    voteAuthorizationType: VoteAuthorizationLayout.Withdrawer,
    votePubkey: vote,
  }).instructions[0];

  test('AuthorizeWithSeed shows the new authority from the data', () => {
    const decoded = decodeIx(VOTE_PROGRAM, {
      data: withSeed.data,
      keys: [...withSeed.keys, meta(key())],
    });
    assert.equal(decoded.instructionName, 'Authorize With Seed');
    assert.deepEqual(decoded.args, {
      authorityType: 'Withdrawer',
      newAuthority: next.toBase58(),
      voteAccount: vote.toBase58(),
      authorityBase: vault.toBase58(),
      authorityOwner: decoy.toBase58(),
      authoritySeed: 'vote-authority',
    });
    assert.equal(decoded.accounts[3].name, 'Unexpected Account');
    assert.deepEqual(decoded.warnings, [VOTE_WITHDRAWER_WARNING]);
    assert.equal(decoded.rawData, withSeed.data.toString('hex'));
  });

  // web3.js has no builder for the checked variants. Layouts: `VoteInstruction` and
  // `VoteAuthorizeCheckedWithSeedArgs` in solana-vote-interface 6.0.2.
  test('AuthorizeChecked takes the new authority from account 3', () => {
    const decoded = decodeIx(VOTE_PROGRAM, {
      data: Buffer.concat([u32(7), u32(1)]),
      keys: [meta(vote), meta(SYSVAR_CLOCK_PUBKEY), meta(vault, true), meta(next, true)],
    });
    assert.equal(decoded.instructionName, 'Authorize Checked');
    assert.equal(decoded.args.authorityType, 'Withdrawer');
    assert.equal(decoded.args.newAuthority, next.toBase58());
    assert.equal(decoded.accounts[3].name, 'New Authority');
    assert.deepEqual(decoded.warnings, [VOTE_WITHDRAWER_WARNING]);
  });

  test('AuthorizeCheckedWithSeed takes the new authority from account 3', () => {
    const decoded = decodeIx(VOTE_PROGRAM, {
      data: Buffer.concat([u32(11), u32(0), decoy.toBuffer(), seedBytes('abc')]),
      keys: [meta(vote), meta(SYSVAR_CLOCK_PUBKEY), meta(vault, true), meta(next, true)],
    });
    assert.equal(decoded.instructionName, 'Authorize Checked With Seed');
    assert.deepEqual(decoded.args, {
      authorityType: 'Voter',
      newAuthority: next.toBase58(),
      voteAccount: vote.toBase58(),
      authorityBase: vault.toBase58(),
      authorityOwner: decoy.toBase58(),
      authoritySeed: 'abc',
    });
    assert.equal(decoded.accounts[3].name, 'New Authority');
    assert.equal(decoded.warnings, undefined);
  });
});

describe('other vote instructions', () => {
  test('InitializeAccount shows node, voter, withdrawer and commission', () => {
    const ix = VoteProgram.initializeAccount({
      votePubkey: vote,
      nodePubkey: vault,
      voteInit: new VoteInit(vault, decoy, next, 7),
    });
    const decoded = decodeIx(VOTE_PROGRAM, ix);
    assert.equal(decoded.instructionName, 'Initialize Account');
    assert.deepEqual(decoded.args, {
      voteAccount: vote.toBase58(),
      nodeAccount: vault.toBase58(),
      authorizedVoter: decoy.toBase58(),
      authorizedWithdrawer: next.toBase58(),
      commission: 7,
    });
    assert.equal(decoded.rawData, ix.data.toString('hex'));
    assert.equal(decoded.warnings, undefined);
  });

  test('UpdateCommission keeps its name and reads the byte after the tag', () => {
    const decoded = decodeIx(VOTE_PROGRAM, {
      data: Buffer.from('0500000011', 'hex'),
      keys: [meta(vote), meta(vault, true)],
    });
    assert.equal(decoded.instructionName, 'updateCommission');
    assert.equal(decoded.instructionTitle, 'Update Commission');
    assert.equal(decoded.args.commission, 17);
  });

  test('UpdateValidatorIdentity shows the new identity', () => {
    const ix = VoteProgram.updateValidatorIdentity({
      votePubkey: vote,
      authorizedWithdrawerPubkey: vault,
      nodePubkey: next,
    }).instructions[0];
    const decoded = decodeIx(VOTE_PROGRAM, ix);
    assert.equal(decoded.args.newIdentity, next.toBase58());
    assert.equal(decoded.warnings, undefined);
  });

  test('the tag is a u32, and an instruction that is only named says so', () => {
    const towerSync = decodeIx(VOTE_PROGRAM, {
      data: u32(14),
      keys: [meta(vote), meta(vault, true)],
    });
    assert.equal(towerSync.instructionName, 'Tower Sync');
    assert.deepEqual(towerSync.warnings, [UNREADABLE_WARNING]);
    const unknown = decodeIx(VOTE_PROGRAM, { data: u32(0x101), keys: [meta(vote)] });
    assert.equal(unknown.instructionName, 'Unknown Vote Instruction');
    assert.equal(unknown.accounts[0].name, 'Account 1');
    assert.equal(unknown.rawData, '01010000');
    assert.deepEqual(unknown.warnings, [UNREADABLE_WARNING]);
  });
});
