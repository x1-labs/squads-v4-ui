import { createContext, useContext, ReactNode } from 'react';
import { onePerTransaction, scopeKey } from '@/lib/scopedQueue';
import type { Queued } from '@/lib/scopedQueue';
import { useMultisigData } from './useMultisigData';
import { useScopedQueue } from './useScopedQueue';
import type { ScopedQueue } from './useScopedQueue';

/** Max cancels in a single transaction (each adds ~47 bytes; ~20 fit) */
export const MAX_BATCH_CANCELS = 12;

/** Canceling at threshold is final, so it matters most here that an item keeps its scope. */
export interface BatchCancelItem extends Queued {
  multisigPda: string;
  transactionIndex: number;
  label: string;
}

type NewItem = Omit<BatchCancelItem, 'id' | 'scope'>;

const BatchCancelsContext = createContext<ScopedQueue<BatchCancelItem> | null>(null);

const fits = onePerTransaction(MAX_BATCH_CANCELS);

export function BatchCancelsProvider({ children }: { children: ReactNode }) {
  const queue = useScopedQueue<BatchCancelItem>(fits);
  return <BatchCancelsContext.Provider value={queue}>{children}</BatchCancelsContext.Provider>;
}

/**
 * The cancel queue for the current network and program (the RPC URL and
 * program ID the panel reads and sends with). Items queued under other Settings
 * stay in the store but are invisible here until those Settings come back.
 */
export function useBatchCancels() {
  const store = useContext(BatchCancelsContext);
  if (!store) {
    throw new Error('useBatchCancels must be used within a BatchCancelsProvider');
  }
  const { rpcUrl, programId } = useMultisigData();
  const program = programId.toBase58();
  const scopeOf = (multisigPda: string) => scopeKey(rpcUrl, program, multisigPda);

  /** Queue several at once; returns how many were added (skips duplicates, stops at the cap). */
  const addItems = (items: NewItem[]) =>
    store.addItems(items.map((item) => ({ ...item, scope: scopeOf(item.multisigPda) })));

  const itemsFor = (multisigPda: string) =>
    store.items.filter((i) => i.scope === scopeOf(multisigPda));

  return {
    addItem: (item: NewItem) => addItems([item]) === 1,
    addItems,
    removeItem: (id: string) => store.removeItems([id]),
    removeItems: store.removeItems,
    /** Drop every queued item for one multisig (under the current Settings). */
    clearMultisig: (multisigPda: string) => store.clearScope(scopeOf(multisigPda)),
    hasItem: (multisigPda: string, transactionIndex: number) =>
      itemsFor(multisigPda).some((i) => i.transactionIndex === transactionIndex),
    itemsFor,
  };
}
