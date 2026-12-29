import type { LeftOut } from '@/lib/transaction/batchPlan';

/** Why the panel did not send a queued item, under that item's label. */
export function LeftOutReason({ reason }: { reason?: string }) {
  if (!reason) return null;
  return <p className="text-xs text-destructive">Not sent. {reason}</p>;
}

export const leftOutById = (leftOut: LeftOut<{ id: string }>[]): Record<string, string> =>
  Object.fromEntries(leftOut.map(({ item, reason }) => [item.id, reason]));

export const leftOutMessage = (count: number) =>
  `${count} ${count === 1 ? 'item was' : 'items were'} left out. See the reason in the queue.`;
