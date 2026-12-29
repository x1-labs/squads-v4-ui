import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, PublicKey, SystemProgram } from '@solana/web3.js';
import type { AccountInfo, Connection } from '@solana/web3.js';
import * as multisig from '@sqds/multisig';
import { lookUpSquad } from './squadLookup.ts';
import { validateSquadAddress } from './utils.ts';

const { PROGRAM_ID } = multisig;
const squad = Keypair.generate().publicKey;
const member = Keypair.generate().publicKey;

const [squadData] = multisig.accounts.Multisig.fromArgs({
  createKey: member,
  configAuthority: PublicKey.default,
  threshold: 2,
  timeLock: 0,
  transactionIndex: 9,
  staleTransactionIndex: 0,
  rentCollector: null,
  bump: 255,
  members: [{ key: member, permissions: { mask: 7 } }],
}).serialize();

const connectionWith = (data: Buffer | null, owner: PublicKey = PROGRAM_ID) => {
  const info: AccountInfo<Buffer> | null = data && {
    data,
    owner,
    executable: false,
    lamports: 1,
    rentEpoch: 0,
  };
  return { getAccountInfo: async () => info } as unknown as Connection;
};
const failingConnection = {
  getAccountInfo: async () => {
    throw new Error('429 Too Many Requests');
  },
} as unknown as Connection;

describe('lookUpSquad', () => {
  test('finds a squad', async () => {
    const lookup = await lookUpSquad(connectionWith(squadData), squad, PROGRAM_ID);
    assert.ok(lookup.status === 'found');
    assert.equal(lookup.account.threshold, 2);
  });

  test('tells a missing account from one that is not a squad', async () => {
    assert.deepEqual(await lookUpSquad(connectionWith(null), squad, PROGRAM_ID), {
      status: 'missing',
    });
    const wallet = connectionWith(Buffer.alloc(0), SystemProgram.programId);
    assert.equal((await lookUpSquad(wallet, squad, PROGRAM_ID)).status, 'not-a-squad');
  });

  test('refuses a copy of a squad that another program owns', async () => {
    const lookup = await lookUpSquad(connectionWith(squadData, member), squad, PROGRAM_ID);
    assert.ok(lookup.status === 'not-a-squad');
    assert.match(lookup.reason, /not owned by the Squads program/);
  });

  test('rejects when the read fails', async () => {
    await assert.rejects(lookUpSquad(failingConnection, squad, PROGRAM_ID), /429/);
  });
});

describe('validateSquadAddress', () => {
  const address = squad.toBase58();

  test('accepts only a squad of the configured program', async () => {
    assert.deepEqual(await validateSquadAddress(connectionWith(squadData), address, PROGRAM_ID), {
      isValid: true,
    });
    const copy = connectionWith(squadData, member);
    assert.equal((await validateSquadAddress(copy, address, PROGRAM_ID)).isValid, false);
  });

  // The decoder reads this as another key without an error, so look it up nowhere.
  test('refuses an address with a look-alike letter', async () => {
    const real = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
    const lookAlike = real.replace('A', '\u0410');
    const { error } = await validateSquadAddress(connectionWith(squadData), lookAlike, PROGRAM_ID);
    assert.match(error!, /Invalid Solana address/);
  });

  test('says what is wrong', async () => {
    const check = async (connection: Connection, value = address) =>
      (await validateSquadAddress(connection, value, PROGRAM_ID)).error;
    assert.match((await check(connectionWith(null)))!, /does not exist/);
    assert.match((await check(connectionWith(squadData), 'nonsense'))!, /Invalid Solana address/);
    assert.match((await check(failingConnection))!, /Could not read/);
  });
});
