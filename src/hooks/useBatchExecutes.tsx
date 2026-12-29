import { createContext, useContext, ReactNode } from 'react';
import { onePerTransaction } from '@/lib/scopedQueue';
import type { Queued } from '@/lib/scopedQueue';
import { useCurrentScope, useScopedQueue } from './useScopedQueue';
import type { ScopedQueue } from './useScopedQueue';

/** Max executes to batch at once (all go in one transaction) */
export const MAX_BATCH_EXECUTES = 10;

export interface BatchExecuteItem extends Queued {
  transactionIndex: number;
  label: string;
}

const BatchExecutesContext = createContext<ScopedQueue<BatchExecuteItem> | null>(null);

const fits = onePerTransaction(MAX_BATCH_EXECUTES);

export function BatchExecutesProvider({ children }: { children: ReactNode }) {
  const queue = useScopedQueue<BatchExecuteItem>(fits);
  return <BatchExecutesContext.Provider value={queue}>{children}</BatchExecutesContext.Provider>;
}

/** The execute queue of the selected squad, under the current Settings. */
export function useBatchExecutes() {
  const queue = useContext(BatchExecutesContext);
  if (!queue) {
    throw new Error('useBatchExecutes must be used within a BatchExecutesProvider');
  }
  const scope = useCurrentScope();
  const items = queue.items.filter((item) => item.scope === scope);

  return {
    items,
    addItem: (item: Omit<BatchExecuteItem, 'id' | 'scope'>): boolean =>
      scope !== null && queue.addItems([{ ...item, scope }]) === 1,
    removeItem: (id: string) => queue.removeItems([id]),
    removeItems: queue.removeItems,
    clearAll: () => {
      if (scope !== null) queue.clearScope(scope);
    },
    itemCount: items.length,
    hasItem: (transactionIndex: number) =>
      items.some((item) => item.transactionIndex === transactionIndex),
  };
}
