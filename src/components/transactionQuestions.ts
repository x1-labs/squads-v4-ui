import type { SkippedTestAnswer } from '../lib/transaction/simulateVaultInstructions';
import { askQuestion } from './QuestionDialog';

/** Asks what to do when the test before a proposal could not run. */
export function askAboutSkippedTest(): Promise<SkippedTestAnswer> {
  return askQuestion<SkippedTestAnswer>({
    title: 'This proposal could not be tested',
    text: 'The RPC did not run the test. Without it, your squad may approve a proposal that fails when it is executed.',
    choices: [
      { label: 'Cancel', value: 'cancel', variant: 'ghost' },
      { label: 'Propose anyway', value: 'continue', variant: 'outline' },
      { label: 'Try again', value: 'retry' },
    ],
    closed: 'cancel',
  });
}

/** Asks whether to sign again after the wallet returned a signature too late to send. */
export function askToSignAgain(signMs: number): Promise<boolean> {
  return askQuestion<boolean>({
    title: 'The transaction expired in your wallet',
    text: `You approved it after ${Math.round(signMs / 1000)}s, which was too late to send it. Nothing was sent.`,
    choices: [
      { label: 'Dismiss', value: false, variant: 'ghost' },
      { label: 'Sign again', value: true },
    ],
    closed: false,
  });
}
