import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { NONCE_ACCOUNT_LENGTH, StakeProgram, SystemProgram } from '@solana/web3.js';
import { SYSTEM_PROGRAM, ownershipWarning } from './system.ts';
import { UNREADABLE_WARNING, trailingBytesWarning } from './decode.ts';
import { decodeIx, key, meta, u32, u64 } from './testHelpers.ts';

const vault = key();
const other = key();
const base = key();
const programId = key();

const names = (decoded: ReturnType<typeof decodeIx>) => decoded.accounts.map((a) => a.name);

describe('system instructions that change the owner', () => {
  test('Assign shows the new owner and a warning', () => {
    const ix = SystemProgram.assign({ accountPubkey: vault, programId });
    const decoded = decodeIx(SYSTEM_PROGRAM, ix);
    assert.equal(decoded.instructionName, 'Assign');
    assert.deepEqual(decoded.args, { owner: programId.toBase58() });
    assert.deepEqual(decoded.warnings, [ownershipWarning(vault.toBase58(), programId.toBase58())]);
    assert.match(decoded.warnings![0], new RegExp(`${vault.toBase58()}.*${programId.toBase58()}`));
    assert.equal(decoded.rawData, ix.data.toString('hex'));
  });

  test('Assign to the System program changes nothing and has no warning', () => {
    const ix = SystemProgram.assign({ accountPubkey: vault, programId: SystemProgram.programId });
    assert.equal(decodeIx(SYSTEM_PROGRAM, ix).warnings, undefined);
  });

  test('AssignWithSeed', () => {
    const decoded = decodeIx(
      SYSTEM_PROGRAM,
      SystemProgram.assign({ accountPubkey: other, basePubkey: base, seed: 'abc', programId })
    );
    assert.equal(decoded.instructionName, 'Assign With Seed');
    assert.deepEqual(decoded.args, {
      base: base.toBase58(),
      seed: 'abc',
      owner: programId.toBase58(),
    });
    assert.deepEqual(names(decoded), ['Assigned Account', 'Base Account']);
    assert.deepEqual(decoded.warnings, [ownershipWarning(other.toBase58(), programId.toBase58())]);
  });

  test('AllocateWithSeed also changes the owner', () => {
    const decoded = decodeIx(
      SYSTEM_PROGRAM,
      SystemProgram.allocate({
        accountPubkey: other,
        basePubkey: base,
        seed: 'abc',
        space: 200,
        programId,
      })
    );
    assert.equal(decoded.instructionName, 'Allocate');
    assert.equal(decoded.instructionTitle, 'Allocate With Seed');
    assert.deepEqual(decoded.args, {
      base: base.toBase58(),
      seed: 'abc',
      space: '200',
      owner: programId.toBase58(),
    });
    assert.deepEqual(decoded.warnings, [ownershipWarning(other.toBase58(), programId.toBase58())]);
  });

  test('the new account of a stake split has no warning', () => {
    const [allocate] = StakeProgram.splitWithSeed({
      stakePubkey: other,
      authorizedPubkey: vault,
      splitStakePubkey: key(),
      basePubkey: vault,
      seed: 'split',
      lamports: 5,
    }).instructions;
    const decoded = decodeIx(SYSTEM_PROGRAM, allocate);
    assert.equal(decoded.instructionTitle, 'Allocate With Seed');
    assert.equal(decoded.args.owner, StakeProgram.programId.toBase58());
    assert.equal(decoded.warnings, undefined);
  });

  // Not in web3.js. Layout and accounts: `CreateAccountAllowPrefund` in solana-system-interface 3.3.0.
  test('CreateAccountAllowPrefund can take over a funded account', () => {
    const decoded = decodeIx(SYSTEM_PROGRAM, {
      data: Buffer.concat([u32(13), u64(5n), u64(6n), programId.toBuffer()]),
      keys: [meta(vault, true), meta(other, true)],
    });
    assert.equal(decoded.instructionName, 'Create Account Allow Prefund');
    assert.deepEqual(decoded.args, { lamports: '5', space: '6', owner: programId.toBase58() });
    assert.deepEqual(names(decoded), ['New Account', 'Funding Account']);
    assert.deepEqual(decoded.warnings, [ownershipWarning(vault.toBase58(), programId.toBase58())]);
  });
});

describe('system transfers and account creation', () => {
  test('Transfer', () => {
    const decoded = decodeIx(
      SYSTEM_PROGRAM,
      SystemProgram.transfer({ fromPubkey: vault, toPubkey: other, lamports: 1_500n })
    );
    assert.equal(decoded.instructionName, 'Transfer');
    assert.deepEqual(decoded.args, { lamports: '1500' });
    assert.deepEqual(decoded.data, {
      from: vault.toBase58(),
      to: other.toBase58(),
      lamports: 1_500n,
    });
    assert.deepEqual(names(decoded), ['From', 'To']);
    assert.equal(decoded.warnings, undefined);
  });

  test('TransferWithSeed', () => {
    const decoded = decodeIx(
      SYSTEM_PROGRAM,
      SystemProgram.transfer({
        fromPubkey: other,
        basePubkey: base,
        toPubkey: vault,
        lamports: 9,
        seed: 'abc',
        programId,
      })
    );
    assert.equal(decoded.instructionName, 'Transfer With Seed');
    assert.deepEqual(decoded.args, {
      lamports: '9',
      fromSeed: 'abc',
      fromOwner: programId.toBase58(),
    });
    assert.deepEqual(names(decoded), ['From', 'Base Account', 'To']);
  });

  test('CreateAccount and CreateAccountWithSeed', () => {
    const create = decodeIx(
      SYSTEM_PROGRAM,
      SystemProgram.createAccount({
        fromPubkey: vault,
        newAccountPubkey: other,
        lamports: 10,
        space: 20,
        programId,
      })
    );
    assert.equal(create.instructionName, 'Create Account');
    assert.deepEqual(create.args, { lamports: '10', space: '20', owner: programId.toBase58() });
    assert.equal(create.warnings, undefined);

    const withSeed = SystemProgram.createAccountWithSeed({
      fromPubkey: vault,
      newAccountPubkey: other,
      basePubkey: vault,
      seed: 'stake:1',
      lamports: 10,
      space: 200,
      programId,
    });
    const decoded = decodeIx(SYSTEM_PROGRAM, withSeed);
    assert.equal(decoded.instructionName, 'Create Account With Seed');
    assert.deepEqual(decoded.args, {
      base: vault.toBase58(),
      seed: 'stake:1',
      lamports: '10',
      space: '200',
      owner: programId.toBase58(),
    });
    assert.equal(decoded.warnings, undefined);

    // It used to be shown as "Assign" when it could not be read.
    const short = decodeIx(SYSTEM_PROGRAM, {
      data: withSeed.data.subarray(0, 40),
      keys: withSeed.keys,
    });
    assert.equal(short.instructionName, 'Create Account With Seed');
    assert.deepEqual(short.args, {});
    assert.deepEqual(short.warnings, [UNREADABLE_WARNING]);
  });

  test('Allocate is type 8', () => {
    const decoded = decodeIx(
      SYSTEM_PROGRAM,
      SystemProgram.allocate({ accountPubkey: vault, space: 165 })
    );
    assert.equal(decoded.instructionName, 'Allocate');
    assert.deepEqual(decoded.args, { space: '165' });
    assert.match(decoded.warnings![0], new RegExp(vault.toBase58()));
  });
});

describe('nonce accounts', () => {
  test('all nonce instructions from web3.js', () => {
    const [, initialize] = SystemProgram.createNonceAccount({
      fromPubkey: vault,
      noncePubkey: other,
      authorizedPubkey: base,
      lamports: NONCE_ACCOUNT_LENGTH,
    }).instructions;
    const init = decodeIx(SYSTEM_PROGRAM, initialize);
    assert.equal(init.instructionName, 'Initialize Nonce Account');
    assert.deepEqual(init.args, { authority: base.toBase58() });

    const advance = decodeIx(
      SYSTEM_PROGRAM,
      SystemProgram.nonceAdvance({ noncePubkey: other, authorizedPubkey: vault })
    );
    assert.equal(advance.instructionName, 'Advance Nonce Account');
    assert.equal(advance.warnings, undefined);

    const withdraw = decodeIx(
      SYSTEM_PROGRAM,
      SystemProgram.nonceWithdraw({
        noncePubkey: other,
        authorizedPubkey: vault,
        toPubkey: base,
        lamports: 77,
      })
    );
    assert.equal(withdraw.instructionName, 'Withdraw Nonce Account');
    assert.deepEqual(withdraw.args, { lamports: '77' });
    assert.deepEqual(names(withdraw), [
      'Nonce Account',
      'Recipient',
      'Recent Blockhashes Sysvar',
      'Rent Sysvar',
      'Nonce Authority',
    ]);

    const authorize = decodeIx(
      SYSTEM_PROGRAM,
      SystemProgram.nonceAuthorize({
        noncePubkey: other,
        authorizedPubkey: vault,
        newAuthorizedPubkey: base,
      })
    );
    assert.equal(authorize.instructionName, 'Authorize Nonce Account');
    assert.deepEqual(authorize.args, { newAuthority: base.toBase58() });
    assert.match(authorize.warnings![0], new RegExp(base.toBase58()));

    const upgrade = decodeIx(SYSTEM_PROGRAM, { data: u32(12), keys: [meta(other)] });
    assert.equal(upgrade.instructionName, 'Upgrade Nonce Account');
    assert.equal(upgrade.warnings, undefined);
  });
});

describe('system data that is not as expected', () => {
  test('empty, short and unknown data does not throw', () => {
    for (const data of [Buffer.alloc(0), Buffer.from([1]), u32(99)]) {
      const decoded = decodeIx(SYSTEM_PROGRAM, { data, keys: [meta(vault)] });
      assert.equal(decoded.instructionName, 'Unknown System Instruction');
      assert.equal(decoded.rawData, data.toString('hex'));
      assert.deepEqual(decoded.warnings, [UNREADABLE_WARNING]);
    }
  });

  test('a seed length past the end of the data is not decoded', () => {
    const data = Buffer.concat([u32(10), base.toBuffer(), u64((1n << 64n) - 1n), Buffer.alloc(40)]);
    const decoded = decodeIx(SYSTEM_PROGRAM, { data, keys: [meta(vault), meta(base)] });
    assert.deepEqual(decoded.args, {});
    assert.deepEqual(decoded.warnings, [UNREADABLE_WARNING]);
  });

  test('extra bytes and missing accounts get a warning', () => {
    const ix = SystemProgram.transfer({ fromPubkey: vault, toPubkey: other, lamports: 1_500n });
    const decoded = decodeIx(SYSTEM_PROGRAM, {
      data: Buffer.concat([ix.data, Buffer.alloc(2)]),
      keys: ix.keys.slice(0, 1),
    });
    assert.deepEqual(decoded.args, { lamports: '1500' });
    assert.ok(decoded.warnings?.includes(trailingBytesWarning(2)));
    assert.equal(decoded.warnings?.length, 2);
  });
});
