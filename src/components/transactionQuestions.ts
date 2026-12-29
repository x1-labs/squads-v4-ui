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
  const accounts = payments.map(({ account, owner }) =>
    owner
      ? `Token account: ${account}\nOwner now: ${owner}`
      : `Token account: ${account}\nNo owner: there is no token account at this address now.`
  );
  return askQuestion<boolean>({
    title: 'Check who gets the tokens',
    text: [
      "This proposal pays tokens into an account that is not its owner's associated token account. Such an account can get another owner before the proposal is executed.",
      ...accounts,
      'Continue only if you know this owner and this token account.',
    ].join('\n\n'),
    choices: [
      { label: 'Cancel', value: false, variant: 'ghost' },
      { label: `${action} anyway`, value: true, variant: 'destructive' },
    ],
    closed: false,
  });
}
