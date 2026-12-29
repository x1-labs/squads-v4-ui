import { AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import type { SkippedTestAnswer } from '@/lib/transaction/simulateVaultInstructions';
import { askInToast } from './askInToast';
import { Button } from './ui/button';

/** Card shown when the instructions could not be tested before the proposal. */
const SkippedTestToast = ({ onAnswer }: { onAnswer: (answer: SkippedTestAnswer) => void }) => (
  <div className="w-[356px] rounded-lg border border-border bg-background p-4 text-foreground shadow-lg">
    <div className="flex gap-3">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
      <div className="space-y-1">
        <p className="text-sm font-semibold">This proposal could not be tested</p>
        <p className="text-sm text-muted-foreground">
          The RPC did not run the test. Without it, your squad may approve a proposal that fails
          when it is executed.
        </p>
      </div>
    </div>
    <div className="mt-4 flex justify-end gap-2">
      <Button size="sm" variant="ghost" onClick={() => onAnswer('cancel')}>
        Cancel
      </Button>
      <Button size="sm" variant="outline" onClick={() => onAnswer('continue')}>
        Propose anyway
      </Button>
      <Button size="sm" onClick={() => onAnswer('retry')}>
        Try again
      </Button>
    </div>
  </div>
);

/**
 * Asks what to do when the test could not run. `progressId` is the toast that
 * shows the progress: it comes back when the member goes on. Leave it out when
 * the caller shows the progress somewhere else, or nothing would close the toast.
 */
export async function askAboutSkippedTest(progressId?: string): Promise<SkippedTestAnswer> {
  const answer = await askInToast<SkippedTestAnswer>(
    progressId ?? 'proposal',
    'skipped-test',
    'cancel',
    (onAnswer) => <SkippedTestToast onAnswer={onAnswer} />
  );
  if (progressId && answer !== 'cancel') {
    const message = answer === 'retry' ? 'Testing the proposal...' : 'Preparing the proposal...';
    toast.loading(message, { id: progressId });
  }
  return answer;
}
