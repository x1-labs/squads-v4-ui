/**
 * Bookkeeping of the batch queues. A queue outlives navigation and Settings
 * changes, and a queued transaction index or vault instruction only means
 * something within one squad, on one network, under one program. So every item
 * records where it was queued, and is only ever shown or sent there.
 */
export interface Queued {
  id: string;
  /** See scopeKey. */
  scope: string;
}

/** Whether `item` may join the items already queued in its scope. */
export type Fits<T extends Queued> = (sameScope: T[], item: Omit<T, 'id'>) => boolean;

export const scopeKey = (rpcUrl: string, programId: string, multisigPda: string) =>
  `${rpcUrl}|${programId}|${multisigPda}`;

let nextId = 1;

/** The queue with every incoming item that fits. Items that do not fit are skipped. */
export function enqueue<T extends Queued>(
  queue: T[],
  incoming: Omit<T, 'id'>[],
  fits: Fits<T>
): T[] {
  const next = [...queue];
  for (const item of incoming) {
    const sameScope = next.filter((queued) => queued.scope === item.scope);
    if (fits(sameScope, item)) next.push({ ...item, id: `queued-${nextId++}` } as T);
  }
  return next;
}

/** Each transaction once, and at most `max` in one scope. */
export const onePerTransaction =
  (max: number) =>
  (sameScope: { transactionIndex: number }[], item: { transactionIndex: number }): boolean =>
    sameScope.length < max &&
    !sameScope.some((queued) => queued.transactionIndex === item.transactionIndex);
