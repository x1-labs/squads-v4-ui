import { createContext, useContext, ReactNode } from 'react';
import { onePerTransaction } from '@/lib/scopedQueue';
import type { Queued } from '@/lib/scopedQueue';
import { useCurrentScope, useScopedQueue } from './useScopedQueue';
import type { ScopedQueue } from './useScopedQueue';

/** Max approvals that fit in a single transaction */
export const MAX_BATCH_APPROVALS = 12;

export interface BatchApprovalItem extends Queued {
  transactionIndex: number;
  /** Proposal status that the member saw when they queued it. */
  proposalStatus: string;
  label: string;
}

const BatchApprovalsContext = createContext<ScopedQueue<BatchApprovalItem> | null>(null);

const fits = onePerTransaction(MAX_BATCH_APPROVALS);

export function BatchApprovalsProvider({ children }: { children: ReactNode }) {
  const queue = useScopedQueue<BatchApprovalItem>(fits);
  return <BatchApprovalsContext.Provider value={queue}>{children}</BatchApprovalsContext.Provider>;
}

/** The approval queue of the selected squad, under the current Settings. */
export function useBatchApprovals() {
  const queue = useContext(BatchApprovalsContext);
  if (!queue) {
    throw new Error('useBatchApprovals must be used within a BatchApprovalsProvider');
  }
  const scope = useCurrentScope();
  const items = queue.items.filter((item) => item.scope === scope);

  return {
    items,
    addItem: (item: Omit<BatchApprovalItem, 'id' | 'scope'>): boolean =>
      scope !== null && queue.addItems([{ ...item, scope }]) === 1,
    removeItem: (id: string) => queue.removeItems([id]),
    removeItems: queue.removeItems,
    clearAll: () => {
      if (scope !== null) queue.clearScope(scope);
    },
    itemCount: items.length,
    remainingSlots: Math.max(0, MAX_BATCH_APPROVALS - items.length),
    hasItem: (transactionIndex: number) =>
      items.some((item) => item.transactionIndex === transactionIndex),
  };
}
