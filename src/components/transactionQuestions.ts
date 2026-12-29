import { toast } from 'sonner';
import type { SkippedTestAnswer } from '../lib/transaction/simulateVaultInstructions';
import type { TokenPayment } from '../lib/transaction/tokenPayments';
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

/** Asks before tokens go to an account that can still get another owner. */
export function askAboutTokenPayments(
  payments: TokenPayment[],
  action: 'Approve' | 'Execute'
): Promise<boolean> {
  // Nothing is in progress while the question is open.
  toast.dismiss('transaction');
  const accounts = payments.map(({ account, owner, problem }) =>
    owner ? `Token account: ${account}\nOwner now: ${owner}` : `Account: ${account}\n${problem}`
  );
  return askQuestion<boolean>({
    title: 'Check who gets the tokens',
    text: [
      "It is not certain who gets the tokens of this proposal. A token account that is not its owner's associated token account can get another owner before the proposal is executed.",
      ...accounts,
      'Continue only if you checked this and know who gets the tokens.',
    ].join('\n\n'),
    choices: [
      { label: 'Cancel', value: false, variant: 'ghost' },
      { label: `${action} anyway`, value: true, variant: 'destructive' },
    ],
    closed: false,
  });
}
