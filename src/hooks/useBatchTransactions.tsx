import { createContext, useContext, ReactNode } from 'react';
import { TransactionInstruction } from '@solana/web3.js';
import type { Queued } from '@/lib/scopedQueue';
import { useMultisigData } from './useMultisigData';
import { useCurrentScope, useScopedQueue } from './useScopedQueue';
import type { ScopedQueue } from './useScopedQueue';

export type BatchItemType =
  | 'unstake'
  | 'withdraw'
  | 'delegate'
  | 'split'
  | 'redelegate'
  | 'merge'
  | 'custom';

export interface BatchItem extends Queued {
  type: BatchItemType;
  label: string;
  description: string;
  instructions: TransactionInstruction[];
  vaultIndex: number;
}

/** Max inner instructions that fit in a single vault transaction (2 delegates = 6 works, 3 = 9 fails) */
export const MAX_BATCH_INSTRUCTIONS = 6;

const instructionCountOf = (items: Pick<BatchItem, 'instructions'>[]) =>
  items.reduce((sum, item) => sum + item.instructions.length, 0);

const fits = (sameScope: BatchItem[], item: Omit<BatchItem, 'id'>) =>
  instructionCountOf([...sameScope, item]) <= MAX_BATCH_INSTRUCTIONS;

const BatchTransactionsContext = createContext<ScopedQueue<BatchItem> | null>(null);

export function BatchTransactionsProvider({ children }: { children: ReactNode }) {
  const queue = useScopedQueue<BatchItem>(fits);
  return (
    <BatchTransactionsContext.Provider value={queue}>{children}</BatchTransactionsContext.Provider>
  );
}

/**
 * The instruction queue of the selected vault, under the current Settings. The
 * instructions name the vault that must sign them, so unlike a proposal queue
 * this one is also separate for each vault of a squad.
 */
export function useBatchTransactions() {
  const queue = useContext(BatchTransactionsContext);
  if (!queue) {
    throw new Error('useBatchTransactions must be used within a BatchTransactionsProvider');
  }
  const squadScope = useCurrentScope();
  const { vaultIndex } = useMultisigData();
  const scopeOf = (vault: number) => `${squadScope}|${vault}`;
  const items =
    squadScope === null ? [] : queue.items.filter((item) => item.scope === scopeOf(vaultIndex));
  const instructionCount = instructionCountOf(items);

  return {
    items,
    addItem: (item: Omit<BatchItem, 'id' | 'scope'>): boolean =>
      squadScope !== null && queue.addItems([{ ...item, scope: scopeOf(item.vaultIndex) }]) === 1,
    removeItem: (id: string) => queue.removeItems([id]),
    removeItems: queue.removeItems,
    clearAll: () => queue.clearScope(scopeOf(vaultIndex)),
    itemCount: items.length,
    instructionCount,
    remainingInstructions: Math.max(0, MAX_BATCH_INSTRUCTIONS - instructionCount),
  };
}
