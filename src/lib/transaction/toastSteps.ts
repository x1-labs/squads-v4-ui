import { toast } from 'sonner';
import { askToSignAgain } from '../../components/transactionQuestions';
import type { SendStep, StepReporter } from './signSendAndConfirm';

// 'preparing' is silent: the caller's `toast.promise` loading text covers it.
const DEFAULT_MESSAGES: Partial<Record<SendStep, string>> = {
  signing: 'Approve in your wallet...',
  confirming: 'Confirming...',
};

/**
 * An `onStep` callback that narrates the pipeline in a single sonner toast.
 * Every send site used to hand-roll the same closure; the `id` is shared with
 * the caller's `toast.promise`, so success or failure replaces it in place.
 *
 * It also answers the pipeline's "sign again?" question with a dialog, so every
 * send site gets the button without wiring it up. The question can come minutes
 * after the checks before the first signature: `checkAgain` repeats those, and
 * throws when the transaction must not be signed again.
 */
export function toastSteps(
  messages: Partial<Record<SendStep, string>> = {},
  id = 'transaction',
  checkAgain?: () => Promise<void>
): StepReporter {
  const report: StepReporter = (step) => {
    const message = messages[step] ?? DEFAULT_MESSAGES[step];
    if (message) toast.loading(message, { id });
  };
  report.signAgain = async ({ signMs }) => {
    // Nothing is in progress while the question is open.
    toast.dismiss(id);
    if (!(await askToSignAgain(signMs))) return false;
    await checkAgain?.();
    return true;
  };
  return report;
}

/** `expired`: the signature came too late, and the "sign again?" question is open. */
export type PanelStep = SendStep | 'expired';

/**
 * The same for a panel that shows the progress itself. A plain callback works
 * too, but then nobody asks the user to sign again. `checkAgain` as in `toastSteps`.
 */
export function panelSteps(
  showStep: (step: PanelStep) => void,
  checkAgain?: () => Promise<void>
): StepReporter {
  const report: StepReporter = (step) => showStep(step);
  report.signAgain = async ({ signMs }) => {
    showStep('expired');
    if (!(await askToSignAgain(signMs))) return false;
    await checkAgain?.();
    return true;
  };
  return report;
}
