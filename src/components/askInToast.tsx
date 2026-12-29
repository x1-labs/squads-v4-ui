import type { ReactElement } from 'react';
import { toast } from 'sonner';

let questions = 0;

/**
 * Asks a question in a toast of its own. The progress toast (`progressId`) is
 * cleared while the question is open, so the two never show at once. Resolves
 * with the answer, or with `dismissed` if the toast goes away without one.
 */
export function askInToast<T>(
  progressId: string | number,
  name: string,
  dismissed: T,
  render: (answer: (value: T) => void) => ReactElement
): Promise<T> {
  // A new id each time: a toast that is still closing ignores another one with
  // its id, and the caller would wait forever.
  const id = `${progressId}-${name}-${++questions}`;
  toast.dismiss(progressId);
  return new Promise((resolve) => {
    let settled = false;
    const settle = (value: T) => {
      if (settled) return;
      settled = true;
      resolve(value);
      toast.dismiss(id);
    };
    toast.custom(() => render(settle), {
      id,
      duration: Infinity,
      onDismiss: () => settle(dismissed),
      onAutoClose: () => settle(dismissed),
    });
  });
}
