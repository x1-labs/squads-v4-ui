import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { SkippedTestAnswer } from '@/lib/transaction/simulateVaultInstructions';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';

type Answer = (answer: SkippedTestAnswer) => void;

/** Set while `SkippedTestDialog` is on the page. */
let openDialog: ((answer: Answer) => void) | null = null;

/** Asks what to do when the test before a proposal could not run. */
export function askAboutSkippedTest(): Promise<SkippedTestAnswer> {
  return new Promise((resolve) => {
    if (openDialog) openDialog(resolve);
    else resolve('cancel');
  });
}

/**
 * The question of `askAboutSkippedTest`. It is a dialog, not a toast: an open
 * dialog keeps the keyboard focus inside, so a toast above it can't be reached
 * without a mouse. The app renders it once.
 */
export const SkippedTestDialog = () => {
  // Two proposals can be tested at the same time. The second question waits.
  const [questions, setQuestions] = useState<Answer[]>([]);

  useEffect(() => {
    openDialog = (answer) => setQuestions((waiting) => [...waiting, answer]);
    return () => {
      openDialog = null;
    };
  }, []);

  const close: Answer = (value) => {
    questions[0]?.(value);
    setQuestions((waiting) => waiting.slice(1));
  };

  return (
    <Dialog open={questions.length > 0} onOpenChange={(open) => !open && close('cancel')}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-500" />
            This proposal could not be tested
          </DialogTitle>
          <DialogDescription>
            The RPC did not run the test. Without it, your squad may approve a proposal that fails
            when it is executed.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => close('cancel')}>
            Cancel
          </Button>
          <Button variant="outline" onClick={() => close('continue')}>
            Propose anyway
          </Button>
          <Button onClick={() => close('retry')}>Try again</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
