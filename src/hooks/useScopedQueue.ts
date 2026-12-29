import { useCallback, useRef, useState } from 'react';
import { enqueue, scopeKey } from '@/lib/scopedQueue';
import type { Fits, Queued } from '@/lib/scopedQueue';
import { useMultisigData } from './useMultisigData';

export interface ScopedQueue<T extends Queued> {
  /** Items of every scope. Show and send only those of the current one. */
  items: T[];
  /** Returns how many were added. */
  addItems: (items: Omit<T, 'id'>[]) => number;
  removeItems: (ids: string[]) => void;
  clearScope: (scope: string) => void;
}

/** State behind one batch queue provider. `fits` must keep a stable reference. */
export function useScopedQueue<T extends Queued>(fits: Fits<T>): ScopedQueue<T> {
  const [items, setItems] = useState<T[]>([]);
  // The newest queue. React applies state updates later, and one click can add
  // several items, so each answer must count the adds before it.
  const latest = useRef(items);

  const update = useCallback((next: T[]) => {
    latest.current = next;
    setItems(next);
  }, []);

  const addItems = useCallback(
    (incoming: Omit<T, 'id'>[]) => {
      const before = latest.current;
      const next = enqueue(before, incoming, fits);
      update(next);
      return next.length - before.length;
    },
    [fits, update]
  );

  const removeItems = useCallback(
    (ids: string[]) => {
      const drop = new Set(ids);
      update(latest.current.filter((item) => !drop.has(item.id)));
    },
    [update]
  );

  const clearScope = useCallback(
    (scope: string) => update(latest.current.filter((item) => item.scope !== scope)),
    [update]
  );

  return { items, addItems, removeItems, clearScope };
}

/** Scope of the selected squad under the current Settings, or null when no squad is selected. */
export function useCurrentScope(): string | null {
  const { rpcUrl, programId, multisigAddress } = useMultisigData();
  return multisigAddress ? scopeKey(rpcUrl, programId.toBase58(), multisigAddress) : null;
}
