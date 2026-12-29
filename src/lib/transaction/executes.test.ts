import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AddressLookupTableAccount,
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
} from '@solana/web3.js';
import type { AccountInfo, Connection } from '@solana/web3.js';
import {
  AuthorityType,
  createAssociatedTokenAccountIdempotentInstruction,
  createSetAuthorityInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import * as multisig from '@sqds/multisig';
import { createMemoInstruction } from '../utils/memoInstruction.ts';
import { consentCovers, loadExecutes, programsSignedBy } from './executes.ts';

const { PROGRAM_ID } = multisig;
const key = () => Keypair.generate().publicKey;
const squad = key();
const member = key();
const payee = key();
const [vault] = multisig.getVaultPda({ multisigPda: squad, index: 0 });
const [transactionPda] = multisig.getTransactionPda({ multisigPda: squad, index: 7n });

const payFrom = (fromPubkey: PublicKey) =>
  SystemProgram.transfer({ fromPubkey, toPubkey: payee, lamports: 5 });

/** An instruction of an unknown program that asks for a read-only signature. */
const callWithSigner = (programId: PublicKey, signer: PublicKey) =>
  new TransactionInstruction({
    programId,
    keys: [{ pubkey: signer, isSigner: true, isWritable: false }],
    data: Buffer.from([1]),
  });

/** The stored message, compiled by the SDK exactly as a proposal's create does it. */
function compile(
  instructions: TransactionInstruction[],
  addressLookupTableAccounts: AddressLookupTableAccount[] = []
): multisig.generated.VaultTransactionMessage {
  const bytes = multisig.utils.transactionMessageToMultisigTransactionMessageBytes({
    message: new TransactionMessage({
      payerKey: vault,
      recentBlockhash: PublicKey.default.toBase58(),
      instructions,
    }) as any,
    addressLookupTableAccounts,
    vaultPda: vault,
  });
  const [message] = multisig.types.transactionMessageBeet.deserialize(Buffer.from(bytes));
  return {
    ...message,
    instructions: message.instructions.map((ix) => ({
      ...ix,
      accountIndexes: Uint8Array.from(ix.accountIndexes),
      data: Uint8Array.from(ix.data),
    })),
    addressTableLookups: message.addressTableLookups.map((lookup) => ({
      ...lookup,
      writableIndexes: Uint8Array.from(lookup.writableIndexes),
      readonlyIndexes: Uint8Array.from(lookup.readonlyIndexes),
    })),
  };
}

const table = (addresses: PublicKey[]) =>
  new AddressLookupTableAccount({
    key: key(),
    state: {
      deactivationSlot: 2n ** 64n - 1n,
      lastExtendedSlot: 0,
      lastExtendedSlotStartIndex: 0,
      addresses,
    },
  });

const signedBy = (instructions: TransactionInstruction[], who = member) =>
  programsSignedBy(who, compile(instructions), []);

describe('programsSignedBy', () => {
  test('is empty when only the vault signs', () => {
    assert.deepEqual(signedBy([payFrom(vault)]), []);
  });

  test('is empty when the member only receives', () => {
    const toMember = SystemProgram.transfer({ fromPubkey: vault, toPubkey: member, lamports: 5 });
    assert.deepEqual(signedBy([toMember]), []);
  });

  test('names each program that gets the signature once', () => {
    const attacker = key();
    assert.deepEqual(
      signedBy([
        payFrom(vault),
        payFrom(member),
        payFrom(member),
        callWithSigner(attacker, member),
        callWithSigner(key(), vault),
      ]),
      [SystemProgram.programId.toBase58(), attacker.toBase58()]
    );
  });

  test('counts a read-only signature, which can still move tokens', () => {
    const memo = createMemoInstruction('approved', member)!;
    assert.deepEqual(signedBy([memo]), [memo.programId.toBase58()]);
  });

  test('ignores the signature of another wallet', () => {
    assert.deepEqual(signedBy([payFrom(key())]), []);
  });

  // The message is the proposer's bytes, so it can list one key twice. The
  // program takes the signer flag from the position, not from the key.
  test('goes by position when the member is listed twice', () => {
    const program = key();
    const message = (accountIndex: number) => ({
      numSigners: 2,
      numWritableSigners: 1,
      numWritableNonSigners: 1,
      accountKeys: [vault, member, member, program],
      instructions: [
        {
          programIdIndex: 3,
          accountIndexes: Uint8Array.of(accountIndex),
          data: new Uint8Array(),
        },
      ],
      addressTableLookups: [],
    });
    assert.deepEqual(programsSignedBy(member, message(1), []), [program.toBase58()]);
    assert.deepEqual(programsSignedBy(member, message(2), []), []);
  });

  // The program numbers the writable accounts of all tables before the
  // read-only accounts of any table.
  test('names a program that comes from one of two lookup tables', () => {
    const [writable1, writable2, readonly1, program] = [key(), key(), key(), key()];
    const tables = [table([writable1, program]), table([writable2, readonly1])];
    const instruction = new TransactionInstruction({
      programId: program,
      keys: [
        { pubkey: member, isSigner: true, isWritable: true },
        { pubkey: writable1, isSigner: false, isWritable: true },
        { pubkey: writable2, isSigner: false, isWritable: true },
        { pubkey: readonly1, isSigner: false, isWritable: false },
      ],
      data: Buffer.alloc(0),
    });
    const message = compile([instruction], tables);
    assert.equal(message.addressTableLookups.length, 2);
    assert.ok(!message.accountKeys.some((k) => k.equals(program)));
    assert.deepEqual(programsSignedBy(member, message, tables), [program.toBase58()]);
  });

  test('throws when it cannot tell which program gets the signature', () => {
    const program = key();
    const tables = [table([program])];
    const message = compile([callWithSigner(program, member)], tables);
    assert.throws(() => programsSignedBy(member, message, []), /could not be read/);
  });
});

describe('consentCovers', () => {
  const consent = { member: member.toBase58(), programs: ['A', 'B'] };

  test('needs no consent when no program gets the signature', () => {
    assert.ok(consentCovers(null, member, []));
  });

  test('covers only the programs and the wallet the member agreed to', () => {
    assert.ok(consentCovers(consent, member, ['B']));
    assert.ok(!consentCovers(null, member, ['A']));
    assert.ok(!consentCovers(consent, member, ['A', 'C']));
    assert.ok(!consentCovers(consent, payee, ['A']));
  });
});

const info = (data: Buffer): AccountInfo<Buffer> => ({
  data,
  owner: PROGRAM_ID,
  executable: false,
  lamports: 1,
  rentEpoch: 0,
});

/** A connection that serves these accounts and records what was read. */
const connectionWith = (accounts: [PublicKey, Buffer][]) => {
  const byAddress = new Map(accounts.map(([address, data]) => [address.toBase58(), info(data)]));
  return {
    getAccountInfo: async (address: PublicKey) => byAddress.get(address.toBase58()) ?? null,
  } as unknown as Connection;
};

const vaultTransaction = (instructions: TransactionInstruction[]) =>
  multisig.accounts.VaultTransaction.fromArgs({
    multisig: squad,
    creator: payee,
    index: 7,
    bump: 255,
    vaultIndex: 0,
    vaultBump: 254,
    ephemeralSignerBumps: new Uint8Array(),
    message: compile(instructions),
  }).serialize()[0];

const batch = (size: number, executedTransactionIndex: number) =>
  multisig.accounts.Batch.fromArgs({
    multisig: squad,
    creator: payee,
    index: 7,
    bump: 255,
    vaultIndex: 0,
    vaultBump: 254,
    size,
    executedTransactionIndex,
  }).serialize()[0];

const batchTransaction = (
  transactionIndex: number,
  instructions: TransactionInstruction[]
): [PublicKey, Buffer] => [
  multisig.getBatchTransactionPda({ multisigPda: squad, batchIndex: 7n, transactionIndex })[0],
  multisig.accounts.VaultBatchTransaction.fromArgs({
    bump: 255,
    ephemeralSignerBumps: new Uint8Array(),
    message: compile(instructions),
  }).serialize()[0],
];

const load = (accounts: [PublicKey, Buffer][]) =>
  loadExecutes({
    connection: connectionWith(accounts),
    multisigPda: squad,
    transactionIndex: 7,
    programId: PROGRAM_ID,
    member,
  });

describe('loadExecutes', () => {
  test('builds one execute for a vault transaction', async () => {
    const { executes, signedPrograms } = await load([
      [transactionPda, vaultTransaction([payFrom(vault)])],
    ]);
    assert.equal(executes.length, 1);
    assert.ok(executes[0].instruction.programId.equals(PROGRAM_ID));
    assert.deepEqual(signedPrograms, []);
  });

  test('reports a vault transaction that spends from the member', async () => {
    const { signedPrograms } = await load([[transactionPda, vaultTransaction([payFrom(member)])]]);
    assert.deepEqual(signedPrograms, [SystemProgram.programId.toBase58()]);
  });

  // Read as a VaultTransaction, this member key is a huge account list.
  test('executes a config transaction as one, whatever its bytes look like', async () => {
    const newMember = new PublicKey(Buffer.concat([Buffer.alloc(4), Buffer.alloc(28, 0xff)]));
    const [data] = multisig.accounts.ConfigTransaction.fromArgs({
      multisig: squad,
      creator: payee,
      index: 7,
      bump: 255,
      actions: [{ __kind: 'AddMember', newMember: { key: newMember, permissions: { mask: 7 } } }],
    }).serialize();
    const { executes, signedPrograms } = await load([[transactionPda, data]]);
    assert.deepEqual(
      [...executes[0].instruction.data.subarray(0, 8)],
      multisig.generated.configTransactionExecuteInstructionDiscriminator
    );
    assert.deepEqual(signedPrograms, []);
  });

  test('checks every transaction left in a batch, not only the first', async () => {
    const attacker = key();
    const { executes, signedPrograms } = await load([
      [transactionPda, batch(3, 1)],
      batchTransaction(1, [callWithSigner(key(), member)]),
      batchTransaction(2, [payFrom(vault)]),
      batchTransaction(3, [callWithSigner(attacker, member)]),
    ]);
    assert.equal(executes.length, 2);
    assert.deepEqual(signedPrograms, [attacker.toBase58()]);
  });

  test('gives each part of a batch its own token accounts', async () => {
    const mint = key();
    const source = getAssociatedTokenAddressSync(mint, vault, true);
    const payeeAta = getAssociatedTokenAddressSync(mint, payee);
    const planted = key();
    const { executes } = await load([
      [transactionPda, batch(4, 1)],
      batchTransaction(1, [createTransferInstruction(source, key(), vault, 5n)]),
      batchTransaction(2, [
        createAssociatedTokenAccountIdempotentInstruction(vault, payeeAta, payee, mint),
      ]),
      batchTransaction(3, [
        createTransferInstruction(source, payeeAta, vault, 5n),
        createTransferInstruction(source, planted, vault, 5n),
      ]),
      batchTransaction(4, [payFrom(vault)]),
    ]);
    assert.deepEqual(
      executes.map((e) => e.destinations.map((d) => [d.account, d.createdFor])),
      [
        [],
        [
          [payeeAta.toBase58(), payee.toBase58()],
          [planted.toBase58(), null],
        ],
        [],
      ]
    );
  });

  // After part 1 the chain tells who owns the account, so part 2 must read it then.
  test('separates what a part sees before the batch starts from what it sees later', async () => {
    const mint = key();
    const vaultAta = getAssociatedTokenAddressSync(mint, vault, true);
    const { AccountOwner } = AuthorityType;
    const { executes, ownerChanges } = await load([
      [transactionPda, batch(2, 0)],
      batchTransaction(1, [createSetAuthorityInstruction(vaultAta, vault, AccountOwner, payee)]),
      batchTransaction(2, [createTransferInstruction(key(), vaultAta, vault, 5n)]),
    ]);
    const [before] = executes[1].destinations;
    const [now] = executes[1].destinationsNow;
    assert.ok(before.problem?.includes(payee.toBase58()));
    assert.deepEqual([now.account, now.problem], [vaultAta.toBase58(), null]);
    assert.deepEqual(ownerChanges, [vaultAta.toBase58()]);
  });

  test('fails when a transaction of the batch cannot be read', async () => {
    await assert.rejects(
      load([[transactionPda, batch(2, 0)], batchTransaction(1, [payFrom(vault)])])
    );
  });

  test('fails when the transaction does not exist', async () => {
    await assert.rejects(load([]), /no longer exists/);
  });
});
