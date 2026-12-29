import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AddressLookupTableAccount,
  AddressLookupTableProgram,
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
} from '@solana/web3.js';
import type { AccountInfo, Connection } from '@solana/web3.js';
import * as multisig from '@sqds/multisig';
import {
  UnresolvedAddress,
  accountAt,
  loadLookupTables,
  resolveMessageAccounts,
} from './messageAccounts.ts';
import type { LookupTable, VaultMessage } from './messageAccounts.ts';

const newKey = () => Keypair.generate().publicKey;
const vault = newKey();
const payee = newKey();

const table = (addresses: PublicKey[]) =>
  new AddressLookupTableAccount({
    key: newKey(),
    state: {
      deactivationSlot: 2n ** 64n - 1n,
      lastExtendedSlot: 0,
      lastExtendedSlotStartIndex: 0,
      authority: vault,
      addresses,
    },
  });

// Two tables, each with a writable and a read-only entry in use, and programs
// that are themselves loaded from a table.
const [w1, r1, w2, r2, programA, programB] = Array.from({ length: 6 }, newKey);
const table1 = table([newKey(), r1, w1, programA]);
const table2 = table([w2, newKey(), programB, r2]);

const instructions = [
  new TransactionInstruction({
    programId: programA,
    keys: [
      { pubkey: vault, isSigner: true, isWritable: true },
      { pubkey: r2, isSigner: false, isWritable: false },
      { pubkey: w2, isSigner: false, isWritable: true },
      { pubkey: payee, isSigner: false, isWritable: true },
    ],
    data: Buffer.from([2, 0, 0, 0]),
  }),
  new TransactionInstruction({
    programId: programB,
    keys: [
      { pubkey: w1, isSigner: false, isWritable: true },
      { pubkey: r1, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([9]),
  }),
  SystemProgram.transfer({ fromPubkey: vault, toPubkey: w1, lamports: 5 }),
];

/** The message as the SDK stores it on chain, read back. */
const [message] = multisig.types.transactionMessageBeet.deserialize(
  Buffer.from(
    multisig.utils.transactionMessageToMultisigTransactionMessageBytes({
      // The SDK bundles its own copy of web3.js, whose types do not match ours.
      message: new TransactionMessage({
        payerKey: vault,
        recentBlockhash: PublicKey.default.toBase58(),
        instructions,
      }) as any,
      addressLookupTableAccounts: [table1, table2],
      vaultPda: vault,
    })
  )
);

const tables = new Map<string, LookupTable>(
  [table1, table2].map((t) => [t.key.toBase58(), { addresses: t.state.addresses }])
);

describe('resolveMessageAccounts', () => {
  test('the message loads its programs and accounts from both tables', () => {
    assert.equal(message.addressTableLookups.length, 2);
    for (const lookup of message.addressTableLookups) {
      assert.ok(lookup.writableIndexes.length > 0);
      assert.ok(lookup.readonlyIndexes.length > 0);
    }
    for (const key of [w1, r1, w2, r2, programA, programB]) {
      assert.ok(!message.accountKeys.some((k) => k.equals(key)));
    }
  });

  test('gives back the instructions that went in, with their writable flags', () => {
    const accounts = resolveMessageAccounts(message, tables);
    message.instructions.forEach((compiled, i) => {
      const original = instructions[i];
      assert.equal(
        accountAt(accounts, compiled.programIdIndex).pubkey.toBase58(),
        original.programId.toBase58()
      );
      assert.deepEqual(
        Array.from(compiled.accountIndexes, (index) => {
          const { pubkey, isWritable, unresolved } = accountAt(accounts, index);
          return { pubkey: pubkey.toBase58(), isWritable, unresolved };
        }),
        original.keys.map((key) => ({
          pubkey: key.pubkey.toBase58(),
          isWritable: key.isWritable,
          unresolved: undefined,
        }))
      );
    });
  });

  test('flags match the SDK for every account', async () => {
    const { accountMetas } = await multisig.utils.accountsForTransactionExecute({
      connection: {
        getAddressLookupTable: async (key: PublicKey) => ({
          value: [table1, table2].find((t) => t.key.equals(key)) ?? null,
        }),
      } as any,
      transactionPda: newKey(),
      vaultPda: newKey(),
      message: message as unknown as multisig.generated.VaultTransactionMessage,
      ephemeralSignerBumps: [],
    });
    const show = (list: Array<{ pubkey: PublicKey; isSigner: boolean; isWritable: boolean }>) =>
      list.map((a) => `${a.pubkey.toBase58()} ${a.isSigner} ${a.isWritable}`).sort();
    // The SDK lists the lookup tables first; an instruction cannot refer to those.
    assert.deepEqual(
      show(resolveMessageAccounts(message, tables)),
      show(accountMetas.slice(message.addressTableLookups.length))
    );
  });

  test('works without lookup tables', () => {
    const plain: VaultMessage = {
      numSigners: 2,
      numWritableSigners: 1,
      numWritableNonSigners: 1,
      accountKeys: [vault, payee, w1, r1],
      instructions: [],
      addressTableLookups: [],
    };
    assert.deepEqual(
      resolveMessageAccounts(plain, new Map()).map((a) => [a.isSigner, a.isWritable]),
      [
        [true, true],
        [true, false],
        [false, true],
        [false, false],
      ]
    );
  });
});

describe('addresses that cannot be resolved', () => {
  const systemProgram = SystemProgram.programId.toBase58();

  test('a table that did not load leaves only its own entries unresolved', () => {
    const address = table1.key.toBase58();
    const accounts = resolveMessageAccounts(
      message,
      new Map([...tables, [address, { error: 'It failed.' }]])
    );
    const unresolved = accounts.filter((a) => a.unresolved);
    assert.equal(unresolved.length, 3);
    for (const account of unresolved) {
      assert.equal(account.unresolved, 'It failed.');
      assert.match(account.pubkey.toBase58(), new RegExp(`^Unresolved .*${address}`));
    }
    assert.ok(accounts.some((a) => a.pubkey.equals(w2)));
  });

  test('a table that is missing from the map is unresolved, not skipped', () => {
    const accounts = resolveMessageAccounts(message, new Map());
    assert.equal(accounts.filter((a) => a.unresolved).length, 6);
  });

  test('an entry past the end of the table says that it can still be filled', () => {
    const short = new Map([...tables, [table2.key.toBase58(), { addresses: [w2] }]]);
    const unresolved = resolveMessageAccounts(message, short).filter((a) => a.unresolved);
    assert.equal(unresolved.length, 2);
    assert.match(unresolved[0].unresolved!, /can still add any address/);
  });

  test('an index past the last account is unresolved, never the System Program', () => {
    const account = accountAt(resolveMessageAccounts(message, tables), 200);
    assert.match(account.unresolved!, /index 200/);
    assert.notEqual(account.pubkey.toBase58(), systemProgram);
  });

  test('the stand-in cannot pass for a real address', () => {
    const standIn = new UnresolvedAddress('Unresolved (test)');
    assert.equal(`${standIn}`, 'Unresolved (test)');
    assert.equal(JSON.stringify({ standIn }), '{"standIn":"Unresolved (test)"}');
    assert.equal(standIn.equals(), false);
    assert.equal(SystemProgram.programId.equals(standIn), false);
    assert.throws(() => standIn.toBuffer());
    assert.throws(() => standIn.toBytes());
  });
});

describe('loadLookupTables', () => {
  const info = (data: Buffer, owner: PublicKey): AccountInfo<Buffer> => ({
    data,
    owner,
    executable: false,
    lamports: 1,
    rentEpoch: 0,
  });

  /** The on-chain layout: a 56-byte header with the type 1, then the addresses. */
  const tableData = (addresses: PublicKey[]) => {
    const header = Buffer.alloc(56);
    header.writeUInt32LE(1, 0);
    header.writeBigUInt64LE(2n ** 64n - 1n, 4);
    return Buffer.concat([header, ...addresses.map((a) => a.toBuffer())]);
  };

  const connectionWith = (load: (key: PublicKey) => AccountInfo<Buffer> | null) => {
    const requests: PublicKey[][] = [];
    const connection = {
      getMultipleAccountsInfo: async (keys: PublicKey[]) => {
        requests.push(keys);
        return keys.map(load);
      },
    } as unknown as Connection;
    return { connection, requests };
  };

  const messageWith = (keys: PublicKey[]): VaultMessage => ({
    ...message,
    addressTableLookups: keys.map((accountKey) => ({
      accountKey,
      writableIndexes: [0],
      readonlyIndexes: [],
    })),
  });

  test('loads each table once and reads its addresses', async () => {
    const { connection, requests } = connectionWith(() =>
      info(tableData([payee, w1]), AddressLookupTableProgram.programId)
    );
    const key = newKey();
    const loaded = await loadLookupTables(connection, [messageWith([key]), messageWith([key])]);
    assert.deepEqual(
      requests.map((r) => r.length),
      [1]
    );
    const result = loaded.get(key.toBase58());
    assert.ok(result && 'addresses' in result);
    assert.deepEqual(result.addresses.map(String), [payee.toBase58(), w1.toBase58()]);
  });

  test('makes no request for a message without lookup tables', async () => {
    const { connection, requests } = connectionWith(() => null);
    assert.equal((await loadLookupTables(connection, [messageWith([])])).size, 0);
    assert.equal(requests.length, 0);
  });

  test('asks for at most 100 accounts at a time', async () => {
    const { connection, requests } = connectionWith(() => null);
    await loadLookupTables(connection, [messageWith(Array.from({ length: 150 }, newKey))]);
    assert.deepEqual(
      requests.map((r) => r.length),
      [100, 50]
    );
  });

  const errorFor = async (load: (key: PublicKey) => AccountInfo<Buffer> | null) => {
    const key = newKey();
    const loaded = await loadLookupTables(connectionWith(load).connection, [messageWith([key])]);
    const result = loaded.get(key.toBase58());
    assert.ok(result && 'error' in result);
    return result.error;
  };

  test('says why a table could not be read', async () => {
    const { programId } = AddressLookupTableProgram;
    assert.match(await errorFor(() => null), /does not exist/);
    assert.match(await errorFor(() => info(tableData([payee]), newKey())), /not a lookup table/);
    assert.match(await errorFor(() => info(Buffer.alloc(10), programId)), /could not be read/);
    assert.match(
      await errorFor(() => {
        throw new Error('429');
      }),
      /could not be loaded from the network/
    );
  });
});
