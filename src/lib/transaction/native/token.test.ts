import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  AccountState,
  AuthorityType,
  TOKEN_2022_PROGRAM_ID,
  createDisableCpiGuardInstruction,
  createHarvestWithheldTokensToMintInstruction,
  createInitializeDefaultAccountStateInstruction,
  createInitializeMintCloseAuthorityInstruction,
  createInitializeMultisigInstruction,
  createInitializePermanentDelegateInstruction,
  createInitializeTransferFeeConfigInstruction,
  createInitializeTransferHookInstruction,
  createSetAuthorityInstruction,
  createTransferCheckedInstruction,
  createTransferCheckedWithFeeInstruction,
  createUpdateTransferHookInstruction,
  createWithdrawWithheldTokensFromAccountsInstruction,
} from '@solana/spl-token';
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM, tokenAccountName } from './token.ts';
import { UNREADABLE_WARNING, trailingBytesWarning } from './decode.ts';
import { decodeIx, key, meta, u64 } from './testHelpers.ts';

const source = key();
const mint = key();
const destination = key();
const vault = key();
const other = key();
const T22 = TOKEN_2022_PROGRAM_ID;

const names = (decoded: ReturnType<typeof decodeIx>) => decoded.accounts.map((a) => a.name);

describe('Token-2022 transfer fee instructions', () => {
  test('TransferCheckedWithFee shows amount, decimals and fee', () => {
    const ix = createTransferCheckedWithFeeInstruction(
      source,
      mint,
      destination,
      vault,
      123_456_789_012n,
      6,
      5_000n
    );
    const decoded = decodeIx(TOKEN_2022_PROGRAM, ix);
    assert.equal(decoded.programName, 'Token-2022 Program');
    assert.equal(decoded.instructionName, 'Transfer Checked With Fee');
    assert.deepEqual(decoded.args, { amount: '123456789012', decimals: 6, fee: '5000' });
    assert.deepEqual(decoded.data, {
      mint: mint.toBase58(),
      fromTokenAccount: source.toBase58(),
      toTokenAccount: destination.toBase58(),
      authority: vault.toBase58(),
      amount: 123_456_789_012n,
      decimals: 6,
    });
    assert.deepEqual(names(decoded), ['Source', 'Mint', 'Destination', 'Authority']);
    assert.equal(decoded.rawData, ix.data.toString('hex'));
    assert.equal(decoded.warnings, undefined);
  });

  test('extra bytes get a warning, short data is not decoded', () => {
    const { data, keys } = createTransferCheckedWithFeeInstruction(
      source,
      mint,
      destination,
      vault,
      1n,
      6,
      0n
    );
    const long = decodeIx(TOKEN_2022_PROGRAM, { data: Buffer.concat([data, data]), keys });
    assert.equal(long.args.amount, '1');
    assert.deepEqual(long.warnings, [trailingBytesWarning(data.length)]);
    for (let length = 0; length < data.length; length++) {
      const short = decodeIx(TOKEN_2022_PROGRAM, { data: data.subarray(0, length), keys });
      assert.deepEqual(short.args, {});
      assert.deepEqual(short.warnings, [UNREADABLE_WARNING]);
    }
  });

  test('fee config, withheld tokens and harvest', () => {
    const config = decodeIx(
      TOKEN_2022_PROGRAM,
      createInitializeTransferFeeConfigInstruction(mint, vault, other, 25, 900n, T22)
    );
    assert.deepEqual(config.args, {
      transferFeeConfigAuthority: vault.toBase58(),
      withdrawWithheldAuthority: other.toBase58(),
      transferFeeBasisPoints: 25,
      maximumFee: '900',
    });

    const withdraw = decodeIx(
      TOKEN_2022_PROGRAM,
      createWithdrawWithheldTokensFromAccountsInstruction(mint, destination, vault, [], [source])
    );
    assert.equal(withdraw.instructionName, 'Withdraw Withheld Tokens From Accounts');
    assert.deepEqual(withdraw.args, { numTokenAccounts: 1 });
    assert.equal(withdraw.accounts[1].name, 'Fee Receiver');

    const harvest = decodeIx(
      TOKEN_2022_PROGRAM,
      createHarvestWithheldTokensToMintInstruction(mint, [source])
    );
    assert.deepEqual(names(harvest), ['Mint', 'Source Account']);
    assert.equal(harvest.warnings, undefined);
  });

  // spl-token 0.3.11 has no builder. Layout: `TransferFeeInstruction` in spl-token-2022-interface 3.1.1.
  test('SetTransferFee', () => {
    const decoded = decodeIx(TOKEN_2022_PROGRAM, {
      data: Buffer.concat([Buffer.from([26, 5, 0x10, 0x27]), u64(900n)]),
      keys: [meta(mint), meta(vault, true)],
    });
    assert.equal(decoded.instructionName, 'Set Transfer Fee');
    assert.deepEqual(decoded.args, { transferFeeBasisPoints: 10_000, maximumFee: '900' });
  });
});

describe('other Token-2022 instructions', () => {
  test('authorities set by extensions', () => {
    const close = decodeIx(
      TOKEN_2022_PROGRAM,
      createInitializeMintCloseAuthorityInstruction(mint, vault, T22)
    );
    assert.deepEqual(close.args, { closeAuthority: vault.toBase58() });
    // The SDK pads a missing key with zeros. That is not a surprise worth a warning.
    const noClose = decodeIx(
      TOKEN_2022_PROGRAM,
      createInitializeMintCloseAuthorityInstruction(mint, null, T22)
    );
    assert.deepEqual(noClose.args, { closeAuthority: 'None' });
    assert.equal(noClose.warnings, undefined);

    const delegate = decodeIx(
      TOKEN_2022_PROGRAM,
      createInitializePermanentDelegateInstruction(mint, vault, T22)
    );
    assert.deepEqual(delegate.args, { delegate: vault.toBase58() });

    const hook = decodeIx(
      TOKEN_2022_PROGRAM,
      createInitializeTransferHookInstruction(mint, vault, other, T22)
    );
    assert.deepEqual(hook.args, {
      authority: vault.toBase58(),
      transferHookProgramId: other.toBase58(),
    });
    const update = decodeIx(
      TOKEN_2022_PROGRAM,
      createUpdateTransferHookInstruction(mint, vault, other, [], T22)
    );
    assert.equal(update.instructionName, 'Update Transfer Hook');
    assert.deepEqual(update.args, { transferHookProgramId: other.toBase58() });
  });

  test('an instruction with no arguments needs only its name', () => {
    const decoded = decodeIx(TOKEN_2022_PROGRAM, createDisableCpiGuardInstruction(source, vault));
    assert.equal(decoded.instructionName, 'Disable CPI Guard');
    assert.equal(decoded.warnings, undefined);
  });

  test('an instruction that is only named keeps its raw data and a warning', () => {
    const ix = createInitializeDefaultAccountStateInstruction(mint, AccountState.Frozen, T22);
    const decoded = decodeIx(TOKEN_2022_PROGRAM, ix);
    assert.equal(decoded.instructionName, 'Initialize Default Account State');
    assert.deepEqual(decoded.args, {});
    assert.equal(decoded.rawData, ix.data.toString('hex'));
    assert.deepEqual(decoded.warnings, [UNREADABLE_WARNING]);
  });

  test('an unknown sub-instruction names the extension', () => {
    const decoded = decodeIx(TOKEN_2022_PROGRAM, { data: Buffer.from([26, 99]), keys: [] });
    assert.equal(decoded.instructionName, 'Unknown Transfer Fee Instruction');
    assert.deepEqual(decoded.warnings, [UNREADABLE_WARNING]);
  });

  // Not in spl-token 0.3.11. Layout: `UnwrapLamports` in spl-token-2022-interface 3.1.1 and
  // spl-token-interface 3.0.0.
  test('UnwrapLamports', () => {
    const keys = [meta(source), meta(destination), meta(vault, true)];
    const part = decodeIx(TOKEN_PROGRAM, {
      data: Buffer.concat([Buffer.from([45, 1]), u64(8n)]),
      keys,
    });
    assert.equal(part.instructionName, 'Unwrap Lamports');
    assert.deepEqual(part.args, { lamports: '8' });
    const all = decodeIx(TOKEN_PROGRAM, { data: Buffer.from([45, 0]), keys });
    assert.deepEqual(all.args, { lamports: 'The whole balance' });
  });

  test('metadata and group instructions are found by their 8-byte hash', () => {
    const data = createHash('sha256')
      .update('spl_token_metadata_interface:update_the_authority')
      .digest()
      .subarray(0, 8);
    const decoded = decodeIx(TOKEN_2022_PROGRAM, { data, keys: [] });
    assert.equal(decoded.instructionName, 'Update Token Metadata Authority');
    assert.deepEqual(decoded.warnings, [UNREADABLE_WARNING]);
  });

  test('the first token program has no extensions, but has batches', () => {
    const fee = decodeIx(TOKEN_PROGRAM, { data: Buffer.from([26, 1]), keys: [] });
    assert.equal(fee.programName, 'Token Program');
    assert.equal(fee.instructionName, 'Unknown Token Instruction');
    const batch = decodeIx(TOKEN_PROGRAM, { data: Buffer.from([255, 3, 9]), keys: [meta(source)] });
    assert.equal(batch.instructionName, 'Batch');
    assert.equal(batch.accounts[0].name, 'Account 1');
    assert.deepEqual(batch.warnings, [UNREADABLE_WARNING]);
  });
});

describe('base token instructions', () => {
  test('TransferChecked keeps the data the summary needs', () => {
    const decoded = decodeIx(
      TOKEN_PROGRAM,
      createTransferCheckedInstruction(source, mint, destination, vault, 77n, 9, [other])
    );
    assert.equal(decoded.instructionName, 'Transfer Checked');
    assert.deepEqual(decoded.args, { amount: '77', decimals: 9 });
    assert.equal((decoded.data as any).mint, mint.toBase58());
    assert.equal(decoded.accounts[4].name, 'Additional Account');
  });

  test('SetAuthority names the authority of each program', () => {
    const owner = decodeIx(
      TOKEN_PROGRAM,
      createSetAuthorityInstruction(source, vault, AuthorityType.AccountOwner, other)
    );
    assert.deepEqual(owner.args, { authorityType: 'AccountOwner', newAuthority: other.toBase58() });
    const removed = decodeIx(
      TOKEN_PROGRAM,
      createSetAuthorityInstruction(mint, vault, AuthorityType.MintTokens, null)
    );
    assert.deepEqual(removed.args, { authorityType: 'MintTokens', newAuthority: null });
    assert.equal(removed.warnings, undefined);
    const delegate = createSetAuthorityInstruction(
      mint,
      vault,
      AuthorityType.PermanentDelegate,
      other,
      [],
      T22
    );
    assert.equal(decodeIx(TOKEN_2022_PROGRAM, delegate).args.authorityType, 'PermanentDelegate');
    const unknown = decodeIx(TOKEN_PROGRAM, delegate);
    assert.equal(unknown.args.authorityType, 'Unknown (8)');
    assert.deepEqual(unknown.warnings, [UNREADABLE_WARNING]);
  });

  test('account names by position', () => {
    const multisig = createInitializeMultisigInstruction(source, [vault, other], 2);
    assert.deepEqual(names(decodeIx(TOKEN_PROGRAM, multisig)), [
      'Multisig',
      'Rent Sysvar',
      'Multisig Member',
      'Multisig Member',
    ]);
    assert.equal(tokenAccountName(3, 0), 'Source');
    assert.equal(tokenAccountName(3, 3), 'Additional Account');
    assert.equal(tokenAccountName(2, 5), 'Multisig Member');
    assert.equal(tokenAccountName(20, 1), 'Unexpected Account');
    assert.equal(tokenAccountName(99, 1), 'Account 2');
  });
});
