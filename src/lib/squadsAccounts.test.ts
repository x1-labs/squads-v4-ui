import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, PublicKey, SystemProgram } from '@solana/web3.js';
import type { AccountInfo, Connection } from '@solana/web3.js';
import * as multisig from '@sqds/multisig';
import {
  loadMultisig,
  loadSquadsTransaction,
  parseMultisig,
  parseSquadsTransaction,
} from './squadsAccounts.ts';

const { PROGRAM_ID } = multisig;
const squad = Keypair.generate().publicKey;
const creator = Keypair.generate().publicKey;

const info = (data: Buffer, owner: PublicKey = PROGRAM_ID): AccountInfo<Buffer> => ({
  data,
  owner,
  executable: false,
  lamports: 1,
  rentEpoch: 0,
});

const connectionWith = (account: AccountInfo<Buffer> | null) =>
  ({ getAccountInfo: async () => account }) as unknown as Connection;

const [vaultData] = multisig.accounts.VaultTransaction.fromArgs({
  multisig: squad,
  creator,
  index: 7,
  bump: 255,
  vaultIndex: 0,
  vaultBump: 254,
  ephemeralSignerBumps: new Uint8Array(),
  message: {
    numSigners: 1,
    numWritableSigners: 1,
    numWritableNonSigners: 0,
    accountKeys: [creator],
    instructions: [],
    addressTableLookups: [],
  },
}).serialize();

const configData = (newMember: PublicKey) =>
  multisig.accounts.ConfigTransaction.fromArgs({
    multisig: squad,
    creator,
    index: 8,
    bump: 255,
    actions: [
      { __kind: 'AddMember', newMember: { key: newMember, permissions: { mask: 7 } } },
      { __kind: 'ChangeThreshold', newThreshold: 1 },
    ],
  }).serialize()[0];

const [batchData] = multisig.accounts.Batch.fromArgs({
  multisig: squad,
  creator,
  index: 9,
  bump: 255,
  vaultIndex: 0,
  vaultBump: 254,
  size: 3,
  executedTransactionIndex: 1,
}).serialize();

const [multisigData] = multisig.accounts.Multisig.fromArgs({
  createKey: creator,
  configAuthority: PublicKey.default,
  threshold: 2,
  timeLock: 0,
  transactionIndex: 9,
  staleTransactionIndex: 0,
  rentCollector: null,
  bump: 255,
  members: [{ key: creator, permissions: { mask: 7 } }],
}).serialize();

describe('parseSquadsTransaction', () => {
  test('reads each kind by its discriminator', () => {
    const vault = parseSquadsTransaction(info(vaultData), PROGRAM_ID);
    const config = parseSquadsTransaction(info(configData(creator)), PROGRAM_ID);
    const batch = parseSquadsTransaction(info(batchData), PROGRAM_ID);
    assert.equal(vault.kind, 'vault');
    assert.equal(config.kind, 'config');
    assert.equal(batch.kind, 'batch');
    assert.equal(vault.account.index.toString(), '7');
    assert.ok(config.kind === 'config' && config.account.actions.length === 2);
    assert.ok(batch.kind === 'batch' && batch.account.size === 3);
  });

  // A member key is 32 free bytes. Read as a VaultTransaction, these ones are
  // an accountKeys length of 0xffffffff, which used to hang the page.
  test('never reads a config transaction as a vault transaction', () => {
    const key = new PublicKey(Buffer.concat([Buffer.alloc(4), Buffer.alloc(28, 0xff)]));
    const parsed = parseSquadsTransaction(info(configData(key)), PROGRAM_ID);
    assert.ok(parsed.kind === 'config');
    const [action] = parsed.account.actions;
    assert.ok(action.__kind === 'AddMember' && action.newMember.key.equals(key));
  });

  test('refuses an account of another program', () => {
    assert.throws(
      () => parseSquadsTransaction(info(vaultData, creator), PROGRAM_ID),
      /not owned by the Squads program/
    );
  });

  test('refuses other Squads accounts and short data', () => {
    assert.throws(() => parseSquadsTransaction(info(multisigData), PROGRAM_ID), /not a Squads/);
    assert.throws(() => parseSquadsTransaction(info(Buffer.alloc(3)), PROGRAM_ID), /not a Squads/);
  });
});

describe('parseMultisig', () => {
  test('reads a squad', () => {
    assert.equal(parseMultisig(info(multisigData), PROGRAM_ID).threshold, 2);
  });

  test('refuses a look-alike owned by another program', () => {
    assert.throws(
      () => parseMultisig(info(multisigData, creator), PROGRAM_ID),
      /not owned by the Squads program/
    );
  });

  test('refuses a wallet and another Squads account', () => {
    assert.throws(() => parseMultisig(info(Buffer.alloc(0), SystemProgram.programId), PROGRAM_ID));
    assert.throws(() => parseMultisig(info(vaultData), PROGRAM_ID), /not a squad/);
  });
});

describe('loading', () => {
  test('returns null only when the account does not exist', async () => {
    assert.equal(await loadMultisig(connectionWith(null), squad, PROGRAM_ID), null);
    assert.equal(await loadSquadsTransaction(connectionWith(null), squad, PROGRAM_ID), null);
    await assert.rejects(loadMultisig(connectionWith(info(vaultData)), squad, PROGRAM_ID));
  });

  test('loads what it parsed', async () => {
    const loaded = await loadSquadsTransaction(connectionWith(info(batchData)), squad, PROGRAM_ID);
    assert.equal(loaded?.kind, 'batch');
  });
});
