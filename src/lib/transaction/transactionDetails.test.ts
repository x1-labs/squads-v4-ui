import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, PublicKey, SystemProgram } from '@solana/web3.js';
import type { AccountInfo, Connection } from '@solana/web3.js';
import * as multisig from '@sqds/multisig';
import { loadTransactionDetails } from './transactionDetails.ts';

const { PROGRAM_ID } = multisig;
const squad = Keypair.generate().publicKey;
const otherSquad = Keypair.generate().publicKey;
const member = Keypair.generate().publicKey;

const transactionPda = (multisigPda: PublicKey, index: bigint) =>
  multisig.getTransactionPda({ multisigPda, index, programId: PROGRAM_ID })[0];
const proposalPda = (multisigPda: PublicKey, transactionIndex: bigint) =>
  multisig.getProposalPda({ multisigPda, transactionIndex, programId: PROGRAM_ID })[0];

const configData = (multisigPda: PublicKey, index: number) =>
  multisig.accounts.ConfigTransaction.fromArgs({
    multisig: multisigPda,
    creator: member,
    index,
    bump: 255,
    actions: [{ __kind: 'ChangeThreshold', newThreshold: 1 }],
  }).serialize()[0];

const proposalData = (multisigPda: PublicKey, transactionIndex: number) =>
  multisig.accounts.Proposal.fromArgs({
    multisig: multisigPda,
    transactionIndex,
    status: { __kind: 'Active', timestamp: 1 },
    bump: 255,
    approved: [member],
    rejected: [],
    cancelled: [],
  }).serialize()[0];

type Stored = [address: PublicKey, data: Buffer, owner?: PublicKey];

/** A chain that holds only these accounts. */
const chain = (...accounts: Stored[]) =>
  ({
    getAccountInfo: async (address: PublicKey): Promise<AccountInfo<Buffer> | null> => {
      const found = accounts.find(([key]) => key.equals(address));
      if (!found) return null;
      const [, data, owner = PROGRAM_ID] = found;
      return { data, owner, executable: false, lamports: 1, rentEpoch: 0 };
    },
  }) as unknown as Connection;

const load = (connection: Connection, address: PublicKey | string) =>
  loadTransactionDetails(connection, address.toString(), squad, PROGRAM_ID);

describe('loadTransactionDetails', () => {
  const address = transactionPda(squad, 7n);

  test('loads a transaction of the squad with its proposal', async () => {
    const details = await load(
      chain([address, configData(squad, 7)], [proposalPda(squad, 7n), proposalData(squad, 7)]),
      address
    );
    assert.ok(details.status === 'found');
    assert.equal(details.index, 7n);
    assert.equal(details.kind, 'config');
    assert.ok(details.proposal?.approved[0].equals(member));
  });

  test('has no proposal when none was created', async () => {
    const transaction: Stored = [address, configData(squad, 7)];
    const details = await load(chain(transaction), address);
    assert.ok(details.status === 'found' && details.proposal === null);

    // Anyone can send lamports to the address before the proposal exists.
    const funded: Stored = [proposalPda(squad, 7n), Buffer.alloc(0), SystemProgram.programId];
    const withFunds = await load(chain(transaction, funded), address);
    assert.ok(withFunds.status === 'found' && withFunds.proposal === null);
  });

  test('names the squad when the transaction belongs to another one', async () => {
    const foreign = transactionPda(otherSquad, 7n);
    const details = await load(
      chain(
        [foreign, configData(otherSquad, 7)],
        [proposalPda(otherSquad, 7n), proposalData(otherSquad, 7)]
      ),
      foreign
    );
    assert.deepEqual(details, { status: 'other-squad', squad: otherSquad.toBase58() });
  });

  test('refuses an address that is not the one for this squad and index', async () => {
    const wrong = Keypair.generate().publicKey;
    const details = await load(chain([wrong, configData(squad, 7)]), wrong);
    assert.equal(details.status, 'unreadable');
  });

  test('refuses accounts that are not Squads transactions', async () => {
    const copy = await load(chain([address, configData(squad, 7), member]), address);
    assert.ok(copy.status === 'unreadable');
    assert.match(copy.reason, /not owned by the Squads program/);

    const proposal = proposalPda(squad, 7n);
    const other = await load(chain([proposal, proposalData(squad, 7)]), proposal);
    assert.equal(other.status, 'unreadable');
    assert.equal((await load(chain(), 'nonsense')).status, 'unreadable');
  });

  test('refuses an address that decodes to a different text', async () => {
    const real = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
    const details = await load(chain(), real.replace('A', '\u0410'));
    assert.equal(details.status, 'unreadable');
  });

  test('tells a missing account from a failed read', async () => {
    assert.deepEqual(await load(chain(), address), { status: 'missing' });
    const failing = {
      getAccountInfo: async () => {
        throw new Error('429 Too Many Requests');
      },
    } as unknown as Connection;
    await assert.rejects(load(failing, address), /429/);
  });

  // Without this, a failed read would look like a transaction nobody voted on.
  test('rejects when only the proposal cannot be read', async () => {
    const connection = chain([address, configData(squad, 7)]);
    const read = connection.getAccountInfo.bind(connection);
    connection.getAccountInfo = async (key: PublicKey) => {
      if (key.equals(proposalPda(squad, 7n))) throw new Error('429 Too Many Requests');
      return read(key);
    };
    await assert.rejects(load(connection, address), /429/);
  });
});
