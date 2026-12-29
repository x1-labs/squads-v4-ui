import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair } from '@solana/web3.js';
import type { AccountInfo, Connection, PublicKey } from '@solana/web3.js';
import * as multisig from '@sqds/multisig';
import { MAX_BATCH_TRANSACTIONS, loadBatchTransactions } from './batchTransactions.ts';

const { PROGRAM_ID } = multisig;
const squad = Keypair.generate().publicKey;
const index = 9n;

const info = (data: Buffer, owner: PublicKey = PROGRAM_ID): AccountInfo<Buffer> => ({
  data,
  owner,
  executable: false,
  lamports: 1,
  rentEpoch: 0,
});

/** The account data of a batch transaction whose only account is `key`. */
const batchTransaction = (key: PublicKey) =>
  multisig.accounts.VaultBatchTransaction.fromArgs({
    bump: 255,
    ephemeralSignerBumps: new Uint8Array(),
    message: {
      numSigners: 1,
      numWritableSigners: 1,
      numWritableNonSigners: 0,
      accountKeys: [key],
      instructions: [],
      addressTableLookups: [],
    },
  }).serialize()[0];

const address = (number: number) =>
  multisig
    .getBatchTransactionPda({ multisigPda: squad, batchIndex: index, transactionIndex: number })[0]
    .toBase58();

const connectionWith = (accounts: Map<string, AccountInfo<Buffer>>, failFrom = Infinity) => {
  const requests: number[] = [];
  const connection = {
    getMultipleAccountsInfo: async (keys: PublicKey[]) => {
      requests.push(keys.length);
      if (requests.length >= failFrom) throw new Error('429');
      return keys.map((key) => accounts.get(key.toBase58()) ?? null);
    },
  } as unknown as Connection;
  return { connection, requests };
};

const load = (connection: Connection, size: number) =>
  loadBatchTransactions(connection, { multisigPda: squad, index, size }, PROGRAM_ID);

describe('loadBatchTransactions', () => {
  test('loads every transaction in order, numbered from 1', async () => {
    const keys = [1, 2, 3].map(() => Keypair.generate().publicKey);
    const accounts = new Map(keys.map((key, i) => [address(i + 1), info(batchTransaction(key))]));
    const loaded = await load(connectionWith(accounts).connection, 3);
    assert.deepEqual(
      loaded.map((t) => [t.number, 'message' in t && t.message.accountKeys[0].toBase58()]),
      keys.map((key, i) => [i + 1, key.toBase58()])
    );
  });

  test('says which transaction is missing, foreign or of another type', async () => {
    const key = Keypair.generate().publicKey;
    const data = batchTransaction(key);
    const wrongType = Buffer.from(data);
    wrongType[0] ^= 0xff;
    const accounts = new Map([
      [address(1), info(data)],
      [address(3), info(data, key)],
      [address(4), info(wrongType)],
    ]);
    const loaded = await load(connectionWith(accounts).connection, 4);
    assert.ok('message' in loaded[0]);
    const error = (i: number) => {
      const transaction = loaded[i];
      return 'error' in transaction ? transaction.error : undefined;
    };
    assert.match(error(1)!, /Transaction 2 does not exist/);
    assert.match(error(2)!, /Transaction 3 is not a Squads batch transaction/);
    assert.match(error(3)!, /Transaction 4 is not a Squads batch transaction/);
  });

  test('a failed request marks only its own transactions', async () => {
    const accounts = new Map(
      Array.from({ length: 150 }, (_, i) => [
        address(i + 1),
        info(batchTransaction(Keypair.generate().publicKey)),
      ])
    );
    const { connection, requests } = connectionWith(accounts, 2);
    const loaded = await load(connection, 150);
    assert.deepEqual(requests, [100, 50]);
    const failed = loaded.filter((t) => 'error' in t);
    assert.deepEqual([failed.length, failed[0].number], [50, 101]);
    assert.match((failed[0] as { error: string }).error, /could not be loaded from the network/);
  });

  test('stops at the limit for a very large batch', async () => {
    const { connection, requests } = connectionWith(new Map());
    const loaded = await load(connection, 0xffffffff);
    assert.equal(loaded.length, MAX_BATCH_TRANSACTIONS);
    assert.deepEqual(requests, [100, 100]);
  });
});
