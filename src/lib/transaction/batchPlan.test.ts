import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, PublicKey, SystemProgram, TransactionMessage } from '@solana/web3.js';
import type { AccountInfo, Connection, TransactionInstruction } from '@solana/web3.js';
import {
  ACCOUNT_SIZE,
  AccountLayout,
  AuthorityType,
  TOKEN_PROGRAM_ID,
  createSetAuthorityInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import * as multisig from '@sqds/multisig';
import {
  approvalStep,
  batchApprovalStep,
  planBatchApprovals,
  planBatchExecutes,
} from './batchPlan.ts';

const { PROGRAM_ID, accounts } = multisig;
const key = () => Keypair.generate().publicKey;
const squad = key();
const member = key();
const other = key();
const [vault] = multisig.getVaultPda({ multisigPda: squad, index: 0 });
const now = Math.floor(Date.now() / 1000);

type Kind = 'vault' | 'config' | 'batch';
type Status = multisig.generated.ProposalStatus['__kind'];

interface Queued {
  kind?: Kind | null;
  /** Null when the proposal does not exist. */
  status: Status | null;
  approvedAt?: number;
  approved?: PublicKey[];
  rejected?: PublicKey[];
  cancelled?: PublicKey[];
  /** The wallet that the vault transaction spends from. */
  payer?: PublicKey;
  /** What the vault transaction does, instead of a transfer by `payer`. */
  instructions?: TransactionInstruction[];
  /** The transactions in a Squads batch. */
  parts?: TransactionInstruction[][];
}

/** The stored message, compiled by the SDK exactly as a proposal's create does it. */
function compile(instructions: TransactionInstruction[]) {
  const bytes = multisig.utils.transactionMessageToMultisigTransactionMessageBytes({
    message: new TransactionMessage({
      payerKey: vault,
      recentBlockhash: PublicKey.default.toBase58(),
      instructions,
    }) as any,
    addressLookupTableAccounts: [],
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
    addressTableLookups: [],
  };
}

function transactionData(kind: Kind, index: number, tx: Queued): Buffer {
  const { payer = vault, instructions, parts } = tx;
  const common = { multisig: squad, creator: other, index, bump: 255 };
  if (kind === 'config') {
    const actions = [{ __kind: 'ChangeThreshold' as const, newThreshold: 1 }];
    return accounts.ConfigTransaction.fromArgs({ ...common, actions }).serialize()[0];
  }
  const vaultArgs = { ...common, vaultIndex: 0, vaultBump: 254 };
  if (kind === 'batch') {
    const counts = { size: parts?.length ?? 0, executedTransactionIndex: 0 };
    return accounts.Batch.fromArgs({ ...vaultArgs, ...counts }).serialize()[0];
  }
  const signers = payer.equals(vault) ? [vault] : [vault, payer];
  return accounts.VaultTransaction.fromArgs({
    ...vaultArgs,
    ephemeralSignerBumps: new Uint8Array(),
    message: (instructions && compile(instructions)) ?? {
      numSigners: signers.length,
      numWritableSigners: signers.length,
      numWritableNonSigners: 1,
      accountKeys: [...signers, other, SystemProgram.programId],
      instructions: [
        {
          programIdIndex: signers.length + 1,
          accountIndexes: Uint8Array.of(signers.length - 1, signers.length),
          data: new Uint8Array(),
        },
      ],
      addressTableLookups: [],
    },
  }).serialize()[0];
}

const mint = key();
const payeeAta = getAssociatedTokenAddressSync(mint, other);
// An address from a keypair somebody keeps, unlike an associated token account.
const planted = key();
const tokenAccounts: [PublicKey, PublicKey][] = [
  [payeeAta, other],
  [planted, other],
];

const pay = (to: PublicKey) =>
  createTransferInstruction(getAssociatedTokenAddressSync(mint, vault, true), to, vault, 5n);

function tokenAccountData(owner: PublicKey): Buffer {
  const data = Buffer.alloc(ACCOUNT_SIZE);
  AccountLayout.encode(
    {
      mint,
      owner,
      amount: 0n,
      delegateOption: 0,
      delegate: PublicKey.default,
      state: 1,
      isNativeOption: 0,
      isNative: 0n,
      delegatedAmount: 0n,
      closeAuthorityOption: 0,
      closeAuthority: PublicKey.default,
    },
    data
  );
  return data;
}

/** A chain on which the squad has these transactions, by index. */
function chain(
  transactions: Record<number, Queued>,
  {
    staleTransactionIndex = 0,
    timeLock = 0,
    /** Token accounts, by address, with their owner. */
    tokenAccounts = [] as [PublicKey, PublicKey][],
    /** An account that the RPC never returns. */
    unreadable = null as PublicKey | null,
  } = {}
) {
  const byAddress = new Map<string, AccountInfo<Buffer>>();
  const put = (address: PublicKey, data: Buffer, owner = PROGRAM_ID) =>
    byAddress.set(address.toBase58(), {
      data,
      owner,
      executable: false,
      lamports: 1,
      rentEpoch: 0,
    });
  put(
    squad,
    accounts.Multisig.fromArgs({
      createKey: other,
      configAuthority: PublicKey.default,
      threshold: 2,
      timeLock,
      transactionIndex: 99,
      staleTransactionIndex,
      rentCollector: null,
      bump: 255,
      members: [{ key: member, permissions: { mask: 7 } }],
    }).serialize()[0]
  );
  for (const [k, tx] of Object.entries(transactions)) {
    const index = Number(k);
    const kind = tx.kind === undefined ? 'vault' : tx.kind;
    if (kind) {
      const [address] = multisig.getTransactionPda({ multisigPda: squad, index: BigInt(index) });
      put(address, transactionData(kind, index, tx));
    }
    tx.parts?.forEach((instructions, i) => {
      const [address] = multisig.getBatchTransactionPda({
        multisigPda: squad,
        batchIndex: BigInt(index),
        transactionIndex: i + 1,
      });
      const message = compile(instructions);
      const part = { bump: 255, ephemeralSignerBumps: new Uint8Array(), message };
      put(address, accounts.VaultBatchTransaction.fromArgs(part).serialize()[0]);
    });
    if (tx.status) {
      const [address] = multisig.getProposalPda({
        multisigPda: squad,
        transactionIndex: BigInt(index),
      });
      const status =
        tx.status === 'Executing'
          ? { __kind: tx.status }
          : { __kind: tx.status, timestamp: tx.approvedAt ?? now - 60 };
      put(
        address,
        accounts.Proposal.fromArgs({
          multisig: squad,
          transactionIndex: index,
          status,
          bump: 255,
          approved: tx.approved ?? [],
          rejected: tx.rejected ?? [],
          cancelled: tx.cancelled ?? [],
        }).serialize()[0]
      );
    }
  }
  for (const [address, owner] of tokenAccounts) {
    put(address, tokenAccountData(owner), TOKEN_PROGRAM_ID);
  }
  const getAccountInfo = async (address: PublicKey) => {
    if (unreadable?.equals(address)) throw new Error('429 Too Many Requests');
    return byAddress.get(address.toBase58()) ?? null;
  };
  const connection = {
    getAccountInfo,
    getMultipleAccountsInfo: (addresses: PublicKey[]) => Promise.all(addresses.map(getAccountInfo)),
  } as unknown as Connection;
  return { connection, multisigPda: squad, programId: PROGRAM_ID, member };
}

const deadRpc = {
  connection: {
    getMultipleAccountsInfo: async () => {
      throw new Error('429 Too Many Requests');
    },
  } as unknown as Connection,
  multisigPda: squad,
  programId: PROGRAM_ID,
  member,
};

describe('planBatchExecutes', () => {
  const plan = async (transactions: Record<number, Queued>, options = {}) => {
    const items = Object.keys(transactions).map((k) => ({ transactionIndex: Number(k) }));
    const { ready, leftOut } = await planBatchExecutes(items, chain(transactions, options));
    return {
      ready: ready.map(({ item }) => item.transactionIndex),
      leftOut: Object.fromEntries(leftOut.map((l) => [l.item.transactionIndex, l.reason])),
    };
  };

  test('keeps approved vault and config transactions, in queue order', async () => {
    const result = await plan({
      7: { status: 'Approved' },
      8: { status: 'Approved', kind: 'config' },
    });
    assert.deepEqual(result, { ready: [7, 8], leftOut: {} });
  });

  test('leaves out what is no longer approved', async () => {
    const { ready, leftOut } = await plan({
      1: { status: 'Executed' },
      2: { status: 'Cancelled' },
      3: { status: 'Active' },
      4: { status: null },
      5: { status: 'Approved', kind: null },
      6: { status: 'Approved' },
    });
    assert.deepEqual(ready, [6]);
    assert.match(leftOut[1], /executed/);
    assert.match(leftOut[2], /canceled/);
    assert.match(leftOut[3], /active, not approved/);
    assert.match(leftOut[4], /no proposal/);
    assert.match(leftOut[5], /no longer exists/);
  });

  // The list hides Execute for these, though the program would still run them.
  test('leaves out a stale proposal and one the member voted against', async () => {
    const { ready, leftOut } = await plan(
      {
        5: { status: 'Approved' },
        6: { status: 'Approved', cancelled: [member] },
        7: { status: 'Approved', rejected: [member] },
        8: { status: 'Approved', rejected: [other], cancelled: [other] },
      },
      { staleTransactionIndex: 5 }
    );
    assert.deepEqual(ready, [8]);
    assert.match(leftOut[5], /stale/);
    assert.match(leftOut[6], /voted to cancel/);
    assert.match(leftOut[7], /rejected/);
  });

  test('leaves out a proposal whose time lock still runs', async () => {
    const { ready, leftOut } = await plan(
      {
        1: { status: 'Approved', approvedAt: now - 10 },
        2: { status: 'Approved', approvedAt: now - 9999 },
      },
      { timeLock: 3600 }
    );
    assert.deepEqual(ready, [2]);
    assert.match(leftOut[1], /[Tt]ime lock/);
  });

  test("leaves out a Squads batch and what uses the member's own signature", async () => {
    const { ready, leftOut } = await plan({
      1: { status: 'Approved', kind: 'batch' },
      2: { status: 'Approved', payer: member },
      3: { status: 'Approved' },
    });
    assert.deepEqual(ready, [3]);
    assert.match(leftOut[1], /Squads batch/);
    assert.match(leftOut[2], /your own wallet/);
  });

  test('leaves out what does not say for certain who gets the tokens', async () => {
    const { ready, leftOut } = await plan(
      {
        1: { status: 'Approved', instructions: [pay(payeeAta)] },
        2: { status: 'Approved', instructions: [pay(payeeAta), pay(planted)] },
        3: { status: 'Approved', instructions: [pay(key())] },
      },
      { tokenAccounts }
    );
    assert.deepEqual(ready, [1]);
    assert.match(leftOut[2], /not certain who gets its tokens\. Execute it on its own/);
    assert.match(leftOut[3], /not certain/);
  });

  // The queue is one transaction, and the chain shows the owner from before it.
  test('leaves out what pays into an account that a proposal before it gives away', async () => {
    const vaultAta = getAssociatedTokenAddressSync(mint, vault, true);
    const give = createSetAuthorityInstruction(vaultAta, vault, AuthorityType.AccountOwner, other);
    const options = { tokenAccounts: [...tokenAccounts, [vaultAta, vault]] };
    const { ready, leftOut } = await plan(
      {
        1: { status: 'Approved', instructions: [pay(vaultAta)] },
        2: { status: 'Approved', instructions: [give] },
        3: { status: 'Approved', instructions: [pay(vaultAta)] },
        4: { status: 'Approved', instructions: [pay(payeeAta)] },
      },
      options
    );
    assert.deepEqual(ready, [1, 2, 4]);
    assert.match(leftOut[3], /changes who owns the token account/);
  });

  test('leaves out only the one whose token account cannot be read', async () => {
    const { ready, leftOut } = await plan(
      {
        1: { status: 'Approved' },
        2: { status: 'Approved', instructions: [pay(payeeAta)] },
        3: { status: 'Approved', instructions: [pay(planted)] },
      },
      { tokenAccounts, unreadable: planted }
    );
    assert.deepEqual(ready, [1, 2]);
    assert.deepEqual(Object.keys(leftOut), ['3']);
    assert.match(leftOut[3], /Could not check who gets its tokens/);
  });

  test('fails when the proposals cannot be read', async () => {
    await assert.rejects(
      planBatchExecutes([{ transactionIndex: 1 }], deadRpc),
      /nothing was sent.*429/i
    );
  });
});

describe('batchApprovalStep', () => {
  test('approves only a batch that was already final when the member saw it', () => {
    assert.equal(batchApprovalStep('Active', 'Active'), 'approve');
    assert.equal(batchApprovalStep('Draft', 'Draft'), 'activate');
    assert.equal(batchApprovalStep('Draft', 'Active'), 'review');
    assert.equal(batchApprovalStep('None', 'Draft'), 'activate');
    assert.equal(batchApprovalStep('None', 'Active'), 'review');
  });

  // Transactions can be added only while a Draft proposal exists, so a batch
  // without a proposal is empty, and creating the proposal as Active keeps it so.
  test('approves a batch that has no proposal yet', () => {
    assert.equal(batchApprovalStep('None', 'None'), 'approve');
  });
});

describe('approvalStep', () => {
  const step = (tx: Queued, seen: string) => approvalStep(1, seen, chain({ 1: tx }));

  test('approves a vault or config transaction in one step, even as a draft', async () => {
    assert.equal(await step({ status: 'Draft' }, 'Draft'), 'approve');
    assert.equal(await step({ status: null, kind: 'config' }, 'None'), 'approve');
  });

  test('never approves a batch that the page showed as a draft', async () => {
    assert.equal(await step({ status: 'Draft', kind: 'batch' }, 'Draft'), 'activate');
    assert.equal(await step({ status: 'Active', kind: 'batch' }, 'Draft'), 'review');
  });

  test('fails when it cannot read what the transaction is', async () => {
    await assert.rejects(step({ status: null, kind: null }, 'None'), /no longer exists/);
    await assert.rejects(approvalStep(1, 'Draft', deadRpc), /nothing was sent/);
  });
});

describe('planBatchApprovals', () => {
  const plan = async (transactions: Record<number, Queued & { seen?: string }>, options = {}) => {
    const items = Object.entries(transactions).map(([k, tx]) => ({
      transactionIndex: Number(k),
      proposalStatus: tx.seen ?? tx.status ?? 'None',
    }));
    const { ready, leftOut } = await planBatchApprovals(items, chain(transactions, options));
    return {
      ready: ready.map((item) => [item.transactionIndex, item.proposalStatus]),
      leftOut: Object.fromEntries(leftOut.map((l) => [l.item.transactionIndex, l.reason])),
    };
  };

  test('keeps open proposals with their status on chain, not the queued one', async () => {
    const { ready, leftOut } = await plan({
      1: { status: 'Active', seen: 'None' },
      2: { status: 'Draft' },
      3: { status: null, kind: 'config' },
      4: { status: 'Active', kind: 'batch' },
    });
    assert.deepEqual(ready, [
      [1, 'Active'],
      [2, 'Draft'],
      [3, 'None'],
      [4, 'Active'],
    ]);
    assert.deepEqual(leftOut, {});
  });

  test('leaves out a Squads batch that was a draft when it was queued', async () => {
    const { ready, leftOut } = await plan({
      1: { status: 'Draft', kind: 'batch' },
      2: { status: 'Active', kind: 'batch', seen: 'Draft' },
    });
    assert.deepEqual(ready, []);
    assert.match(leftOut[1], /draft/);
    assert.match(leftOut[2], /draft/);
  });

  test('leaves out what the member cannot or need not approve', async () => {
    const { ready, leftOut } = await plan(
      {
        1: { status: 'Active' },
        2: { status: 'Active', approved: [member] },
        3: { status: 'Approved' },
        4: { status: null, kind: null },
        5: { status: 'Active', rejected: [member] },
      },
      { staleTransactionIndex: 1 }
    );
    assert.deepEqual(ready, []);
    assert.match(leftOut[1], /stale/);
    assert.match(leftOut[2], /already approved/);
    assert.match(leftOut[3], /no longer open/);
    assert.match(leftOut[4], /no longer exists/);
    assert.match(leftOut[5], /rejected/);
  });

  test('leaves out what does not say for certain who gets the tokens', async () => {
    const { ready, leftOut } = await plan(
      {
        1: { status: 'Active', instructions: [pay(payeeAta)] },
        2: { status: 'Active', instructions: [pay(planted)] },
        3: { status: 'Active', kind: 'batch', parts: [[pay(payeeAta)], [pay(planted)]] },
        4: { status: 'Active', kind: 'batch', parts: [[pay(payeeAta)], [pay(payeeAta)]] },
      },
      { tokenAccounts }
    );
    assert.deepEqual(ready, [
      [1, 'Active'],
      [4, 'Active'],
    ]);
    assert.match(leftOut[2], /not certain who gets its tokens\. Open it and approve it on its own/);
    assert.match(leftOut[3], /not certain/);
  });

  test('leaves out only the one whose payments cannot be read', async () => {
    const [part] = multisig.getBatchTransactionPda({
      multisigPda: squad,
      batchIndex: 2n,
      transactionIndex: 2,
    });
    const { ready, leftOut } = await plan(
      {
        1: { status: 'Active', instructions: [pay(payeeAta)] },
        2: { status: 'Active', kind: 'batch', parts: [[pay(payeeAta)], [pay(payeeAta)]] },
      },
      { tokenAccounts, unreadable: part }
    );
    assert.deepEqual(ready, [[1, 'Active']]);
    assert.match(leftOut[2], /Could not check who gets its tokens/);
  });

  test('fails when the proposals cannot be read', async () => {
    await assert.rejects(
      planBatchApprovals([{ transactionIndex: 1, proposalStatus: 'None' }], deadRpc),
      /nothing was sent.*429/i
    );
  });
});
