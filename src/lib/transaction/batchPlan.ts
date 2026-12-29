import * as multisig from '@sqds/multisig';
import type { Connection, PublicKey } from '@solana/web3.js';
import { getMultipleAccountsInfoChunked, isTransactionStale } from '../proposals';
import { parseMultisig, parseSquadsTransaction } from '../squadsAccounts';
import type { SquadsTransaction } from '../squadsAccounts';
import { timeLockRemaining } from '../timeLock';
import { prepareExecutes } from './executes';
import type { Execute } from './executes';
import { destinationsToApprove, paymentBlocker } from './tokenPayments';

export interface BatchTarget {
  connection: Connection;
  multisigPda: PublicKey;
  programId: PublicKey;
  /** The member who approves or executes. */
  member: PublicKey;
}

/** A queued item that is not sent, and why, in words for the member. */
export interface LeftOut<T> {
  item: T;
  reason: string;
}

interface QueuedState {
  transaction: SquadsTransaction | null;
  proposal: multisig.generated.Proposal | null;
  stale: boolean;
}

const GONE = 'Its transaction no longer exists.';
const STALE = 'It is stale: the squad config changed after it was created.';

/**
 * The squad and the current state of each queued transaction. Throws when any
 * of it cannot be read, so a failed read never passes for a missing proposal.
 */
async function readQueue(
  indexes: number[],
  { connection, multisigPda, programId }: BatchTarget
): Promise<{ squad: multisig.generated.Multisig; states: QueuedState[] }> {
  const addresses = indexes.flatMap((i) => {
    const index = BigInt(i);
    return [
      multisig.getTransactionPda({ multisigPda, index, programId })[0],
      multisig.getProposalPda({ multisigPda, transactionIndex: index, programId })[0],
    ];
  });
  try {
    const [squadInfo, ...infos] = await getMultipleAccountsInfoChunked(connection, [
      multisigPda,
      ...addresses,
    ]);
    if (!squadInfo) throw new Error('The squad does not exist on this network.');
    const squad = parseMultisig(squadInfo, programId);
    const states = indexes.map((index, k) => {
      const [transaction, proposal] = [infos[2 * k], infos[2 * k + 1]];
      return {
        transaction: transaction && parseSquadsTransaction(transaction, programId),
        proposal: proposal && multisig.accounts.Proposal.fromAccountInfo(proposal)[0],
        stale: isTransactionStale(BigInt(squad.staleTransactionIndex.toString()), index),
      };
    });
    return { squad, states };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not read the proposals, so nothing was sent: ${detail}`);
  }
}

const has = (members: PublicKey[], member: PublicKey) => members.some((m) => m.equals(member));

/** "Cancelled" is how the program spells it. */
const statusWord = (proposal: multisig.generated.Proposal) =>
  proposal.status.__kind === 'Cancelled' ? 'canceled' : proposal.status.__kind.toLowerCase();

/**
 * Splits the execute queue into what can go in one transaction now, with its
 * execute instruction, and what must not. The rules match the Execute buttons,
 * which are hidden for a stale proposal even though the program would run it.
 */
export async function planBatchExecutes<T extends { transactionIndex: number }>(
  items: T[],
  target: BatchTarget
): Promise<{ ready: { item: T; execute: Execute }[]; leftOut: LeftOut<T>[] }> {
  const { squad, states } = await readQueue(
    items.map((item) => item.transactionIndex),
    target
  );
  const now = Date.now() / 1000;

  const blocker = ({ transaction, proposal, stale }: QueuedState): string | null => {
    if (!transaction) return GONE;
    if (!proposal) return 'It has no proposal.';
    if (proposal.status.__kind !== 'Approved')
      return `It is ${statusWord(proposal)}, not approved.`;
    if (stale) return STALE;
    if (has(proposal.cancelled, target.member)) return 'You voted to cancel it.';
    if (has(proposal.rejected, target.member)) return 'You rejected it.';
    const approvedAt = Number(proposal.status.timestamp.toString());
    if (timeLockRemaining(approvedAt, squad.timeLock, now) > 0)
      return 'Its time lock has not ended.';
    if (transaction.kind === 'batch') return 'It is a Squads batch. Execute it on its own.';
    return null;
  };

  const ready: { item: T; execute: Execute }[] = [];
  const leftOut: LeftOut<T>[] = [];
  // The queue runs in one transaction, so an item sees what the ones before it did.
  const changedEarlier = new Set<string>();
  for (const [k, item] of items.entries()) {
    const reason = blocker(states[k]);
    if (reason) {
      leftOut.push({ item, reason });
      continue;
    }
    const { executes, signedPrograms, ownerChanges } = await prepareExecutes(
      states[k].transaction!,
      {
        ...target,
        transactionIndex: item.transactionIndex,
      }
    );
    if (signedPrograms.length > 0) {
      leftOut.push({
        item,
        reason:
          "It uses your own wallet's signature, so it can move that wallet's funds. Execute it on its own.",
      });
      continue;
    }
    const payment = await paymentBlocker(target.connection, () => executes[0].destinations);
    if (payment) {
      leftOut.push({ item, reason: `${payment} Execute it on its own.` });
      continue;
    }
    if (executes[0].destinations.some(({ account }) => changedEarlier.has(account))) {
      leftOut.push({
        item,
        reason:
          'A proposal before it in this queue changes who owns the token account that it pays into. Execute it on its own.',
      });
      continue;
    }
    ownerChanges.forEach((account) => changedEarlier.add(account));
    ready.push({ item, execute: executes[0] });
  }
  return { ready, leftOut };
}

/**
 * What a member who wants to approve a Squads batch may do next. The creator
 * can add transactions while the proposal is a draft. So a member who saw a
 * draft has not seen the final contents, and must not approve in the same step.
 * `seen` and `live` are the proposal status on the member's screen and on chain.
 */
export function batchApprovalStep(seen: string, live: string): 'approve' | 'activate' | 'review' {
  if (live === 'Draft') return 'activate';
  return seen === live ? 'approve' : 'review';
}

/** The next step for one transaction of any kind, whose proposal the page shows as `seen`. */
export async function approvalStep(
  transactionIndex: number,
  seen: string,
  target: BatchTarget
): Promise<'approve' | 'activate' | 'review'> {
  if (seen === 'Active') return 'approve';
  const { states } = await readQueue([transactionIndex], target);
  const [{ transaction, proposal }] = states;
  if (!transaction) throw new Error('This transaction no longer exists on chain.');
  if (transaction.kind !== 'batch') return 'approve';
  return batchApprovalStep(seen, proposal?.status.__kind ?? 'None');
}

/**
 * Splits the approval queue into what this member can approve now, with its
 * status on chain, and what must be left out.
 */
export async function planBatchApprovals<
  T extends { transactionIndex: number; proposalStatus: string },
>(items: T[], target: BatchTarget): Promise<{ ready: T[]; leftOut: LeftOut<T>[] }> {
  const { states } = await readQueue(
    items.map((item) => item.transactionIndex),
    target
  );

  const ready: T[] = [];
  const leftOut: LeftOut<T>[] = [];
  const check = async (item: T, { transaction, proposal, stale }: QueuedState) => {
    const live = proposal?.status.__kind ?? 'None';
    const blocker = async (): Promise<string | null> => {
      if (!transaction) return GONE;
      if (!['None', 'Draft', 'Active'].includes(live)) {
        return `It is ${statusWord(proposal!)}, so it is no longer open for approval.`;
      }
      if (stale) return STALE;
      if (proposal && has(proposal.approved, target.member)) return 'You already approved it.';
      if (proposal && has(proposal.rejected, target.member)) return 'You rejected it.';
      if (
        transaction.kind === 'batch' &&
        batchApprovalStep(item.proposalStatus, live) !== 'approve'
      ) {
        return 'It is a Squads batch that was still a draft, so its contents could change. Open it to review and approve it.';
      }
      const payment = await paymentBlocker(target.connection, () =>
        destinationsToApprove(transaction, { ...target, transactionIndex: item.transactionIndex })
      );
      return payment && `${payment} Open it and approve it on its own.`;
    };
    return { live, reason: await blocker() };
  };
  const checks = await Promise.all(items.map((item, k) => check(item, states[k])));
  items.forEach((item, k) => {
    const { live, reason } = checks[k];
    if (reason) leftOut.push({ item, reason });
    else ready.push({ ...item, proposalStatus: live });
  });
  return { ready, leftOut };
}
