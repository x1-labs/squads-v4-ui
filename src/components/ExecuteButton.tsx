import { PublicKey } from '@solana/web3.js';
import { Button } from './ui/button';
import * as multisig from '@sqds/multisig';
import { useWallet } from '@solana/wallet-adapter-react';
import { useWalletModal } from '@solana/wallet-adapter-react-ui';
import { toast } from 'sonner';
import { Dialog, DialogDescription, DialogHeader } from './ui/dialog';
import { DialogTrigger } from './ui/dialog';
import { DialogContent, DialogTitle } from './ui/dialog';
import { useEffect, useState } from 'react';
import { AlertCircle, Clock } from 'lucide-react';
import { Input } from './ui/input';
import { useMultisigData } from '@/hooks/useMultisigData';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getPriorityFeeMicroLamports } from '../lib/transaction/priorityFee';
import { describeSendError, signSendAndConfirmV0 } from '../lib/transaction/signSendAndConfirm';
import { consentCovers, loadExecutes } from '../lib/transaction/executes';
import type { SignatureConsent } from '../lib/transaction/executes';
import { confirmTokenPayments, readTokenPayments } from '../lib/transaction/tokenPayments';
import type { TokenDestination } from '../lib/transaction/tokenPayments';
import { toastSteps } from '../lib/transaction/toastSteps';
import { useTimeLockStatus } from '@/hooks/useTimeLockStatus';
import { formatCountdown } from '@/lib/timeLock';
import { MemberSignatureWarning } from './MemberSignatureWarning';
import { TokenPaymentList } from './TokenPaymentList';
import { askAboutTokenPayments } from './transactionQuestions';

type ExecuteButtonProps = {
  multisigPda: string;
  transactionIndex: number;
  proposalStatus: string;
  proposal: multisig.generated.Proposal | null;
  programId: string;
};

const ExecuteButton = ({
  multisigPda,
  transactionIndex,
  proposalStatus,
  proposal,
  programId,
}: ExecuteButtonProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const closeDialog = () => {
    setIsOpen(false);
    setErrorMessage(null);
    setPriorityFeeEdited(false);
    setConsent(null);
  };
  const wallet = useWallet();
  const walletModal = useWalletModal();
  const [priorityFeeLamports, setPriorityFeeLamports] = useState<number>(5000);
  // Once the user has typed a fee, the market lookup below must not replace it.
  const [priorityFeeEdited, setPriorityFeeEdited] = useState(false);
  const [computeUnitBudget, setComputeUnitBudget] = useState<number>(200_000);
  const [consent, setConsent] = useState<SignatureConsent | null>(null);

  const timeLock = useTimeLockStatus(proposal, { countdown: true });
  const isTransactionReady = proposalStatus === 'Approved' && !timeLock.locked;
  const executableAtLabel = timeLock.executableAt
    ? new Date(timeLock.executableAt * 1000).toLocaleString()
    : '';

  const { connection, rpcUrl } = useMultisigData();
  const queryClient = useQueryClient();

  const prepare = (member: PublicKey) =>
    loadExecutes({
      connection,
      multisigPda: new PublicKey(multisigPda),
      transactionIndex,
      programId: programId ? new PublicKey(programId) : multisig.PROGRAM_ID,
      member,
    });

  // Programs that would get the member's own signature, and who gets the tokens,
  // looked up when the dialog opens. Undefined until known, which keeps Execute
  // disabled.
  const member = wallet.publicKey;
  const signatureCheck = useQuery({
    queryKey: [
      'execute-signature',
      { rpcUrl, programId, multisigPda, transactionIndex, member: member?.toBase58() },
    ],
    enabled: isOpen && !!member,
    queryFn: async () => {
      const { executes, signedPrograms } = await prepare(member!);
      const destinations = executes.flatMap((execute) => execute.destinations);
      // Only shown here. Execute reads them again, and stops when it cannot.
      const payments = await readTokenPayments(connection, destinations).catch(() => null);
      return { signedPrograms, payments };
    },
    gcTime: 0,
    // Coming back from the wallet's window must not disable Execute for a moment.
    refetchOnWindowFocus: false,
  });
  // Owners can change, so never show the ones from the last time the dialog was open.
  const isChecked = signatureCheck.isSuccess && !signatureCheck.isFetching;
  const signedPrograms = isChecked ? signatureCheck.data.signedPrograms : undefined;
  const payments = isChecked ? signatureCheck.data.payments : undefined;
  const usesMemberSignature = !!signedPrograms && signedPrograms.length > 0;
  const hasConsent =
    !member || (!!signedPrograms && consentCovers(consent, member, signedPrograms));

  // Seed the fee field from the live market when the dialog opens, so the value
  // shown is what this transaction's accounts are actually going for rather than
  // a hardcoded guess. The user stays free to override it — and a value they
  // typed while the lookup was still in flight wins over the lookup.
  useEffect(() => {
    if (!isOpen || priorityFeeEdited) return;
    let cancelled = false;

    const [transactionPda] = multisig.getTransactionPda({
      multisigPda: new PublicKey(multisigPda),
      index: BigInt(transactionIndex),
      programId: programId ? new PublicKey(programId) : multisig.PROGRAM_ID,
    });
    getPriorityFeeMicroLamports(connection, [transactionPda, new PublicKey(multisigPda)]).then(
      (fee) => {
        if (!cancelled) setPriorityFeeLamports(fee);
      }
    );

    // Also fires when `priorityFeeEdited` flips, which is what discards a
    // lookup that was still in flight when the user started typing.
    return () => {
      cancelled = true;
    };
  }, [isOpen, priorityFeeEdited, connection, multisigPda, transactionIndex, programId]);

  const executeTransaction = async () => {
    console.log('[ExecuteButton] Starting execution process', {
      multisigPda,
      transactionIndex,
      proposalStatus,
      wallet: wallet.publicKey?.toBase58(),
      priorityFeeLamports,
      computeUnitBudget,
    });

    // Clear any previous errors
    setErrorMessage(null);

    // Both fields are free text. web3.js feeds the fee through BigInt(), which
    // throws on fractions and NaN, and a NaN limit would be sent as garbage.
    if (!Number.isInteger(priorityFeeLamports) || priorityFeeLamports < 0) {
      throw new Error('Priority fee must be a whole number of micro-lamports per compute unit.');
    }
    if (!Number.isInteger(computeUnitBudget) || computeUnitBudget < 0) {
      throw new Error('Compute unit budget must be a whole number.');
    }

    if (!wallet.publicKey) {
      walletModal.setVisible(true);
      throw new Error('Wallet not connected');
    }
    const member = wallet.publicKey;

    if (timeLock.locked) {
      throw new Error(`Time lock: this proposal can execute after ${executableAtLabel}.`);
    }
    if (!isTransactionReady) {
      throw new Error('Proposal has not reached threshold.');
    }

    // Only the execute instructions. The pipeline attaches the compute budget
    // once simulation has measured what the work actually costs.
    console.log('[ExecuteButton] Building transaction data');
    const { executes, signedPrograms } = await prepare(member);

    // This check decides, whatever the dialog showed. It covers every
    // transaction of a batch before the first one is sent.
    if (!consentCovers(consent, member, signedPrograms)) {
      setConsent(null);
      signatureCheck.refetch();
      throw new Error(
        "This proposal uses your own wallet's signature. Read the warning and confirm it first. Nothing was sent."
      );
    }

    console.log('[ExecuteButton] Built', executes.length, 'transaction(s) data');

    // The owner of a token account can change after the approvals. Ask about all
    // of them before the first transaction is sent.
    const acceptedPayments = new Set<string>();
    const confirmPayments = (destinations: TokenDestination[]) =>
      confirmTokenPayments(
        connection,
        destinations,
        (open) => askAboutTokenPayments(open, 'Execute'),
        acceptedPayments
      );
    await confirmPayments(executes.flatMap((execute) => execute.destinations));

    // Each execute runs the full pipeline on its own: simulate to size compute
    // (the dialog's value is a floor the user can raise), fresh blockhash, sign,
    // rebroadcast until confirmed. Strictly in order — a batch's executes are
    // order-dependent on chain, each one's PDA seeded by the index the previous
    // one advanced, so transaction i+1 cannot even simulate until i has landed.
    // That is also why a batch costs one wallet prompt per execute rather than a
    // single signAllTransactions: signing them all up front on one blockhash
    // meant sizing i+1 blind and racing the window with every confirm.
    const signatures: string[] = [];

    for (let i = 0; i < executes.length; i++) {
      const position = executes.length > 1 ? ` ${i + 1} of ${executes.length}` : '';
      try {
        // Signing the ones before it can have taken minutes.
        if (i > 0) await confirmPayments(executes[i].destinationsNow);
        signatures.push(
          await signSendAndConfirmV0(connection, wallet, [executes[i].instruction], {
            lookupTables: executes[i].lookupTableAccounts,
            label: executes.length > 1 ? `ExecuteButton tx ${i + 1}` : 'ExecuteButton',
            priorityFeeMicroLamports: priorityFeeLamports,
            minComputeUnits: computeUnitBudget,
            onStep: toastSteps(
              {
                preparing: `Simulating transaction${position}...`,
                signing: `Approve transaction${position} in your wallet...`,
                confirming: `Confirming transaction${position}...`,
              },
              'transaction',
              () => confirmPayments(executes[i].destinationsNow)
            ),
          })
        );
      } catch (error) {
        console.error(`[ExecuteButton] Transaction ${i + 1} error:`, error);
        // In a batch, say which one broke and that the earlier ones stand.
        const prefix =
          executes.length > 1
            ? `Transaction ${i + 1} of ${executes.length} failed (${i} already executed): `
            : '';
        throw new Error(`${prefix}${describeSendError(error)}`);
      }
    }

    if (signatures.length === 0) {
      throw new Error('No transactions were sent successfully');
    }

    // All transactions succeeded
    console.log('[ExecuteButton] All transactions confirmed successfully');
    closeDialog();

    // Invalidate all relevant queries to refresh data
    console.log('[ExecuteButton] Invalidating queries');
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['transactions'] }),
      queryClient.invalidateQueries({ queryKey: ['multisig'] }),
      queryClient.invalidateQueries({ queryKey: ['proposal'] }),
      queryClient.invalidateQueries({ queryKey: ['transaction-details'] }),
      queryClient.invalidateQueries({ queryKey: ['spendingLimits'] }),
    ]);

    // Return success result
    console.log('[ExecuteButton] Execution completed successfully');
    return {
      success: true,
      signatures,
      message:
        signatures.length === 1
          ? 'Transaction executed successfully!'
          : `All ${signatures.length} transactions executed successfully!`,
    };
  };
  return (
    <Dialog open={isOpen} onOpenChange={(open) => (open ? setIsOpen(true) : closeDialog())}>
      <DialogTrigger
        disabled={!isTransactionReady}
        className={`inline-flex h-8 items-center gap-1.5 whitespace-nowrap px-3 text-sm ${!isTransactionReady ? `bg-primary/50` : `bg-primary hover:bg-primary/90`} rounded-md text-primary-foreground`}
        onClick={() => setIsOpen(true)}
        title={timeLock.locked ? `Time lock: executable after ${executableAtLabel}` : undefined}
        aria-label={
          timeLock.locked
            ? `Time lock: executable in ${formatCountdown(timeLock.remainingSeconds)}`
            : undefined
        }
      >
        {timeLock.locked ? (
          <>
            <Clock className="h-3.5 w-3.5" />
            <span className="tabular-nums">{formatCountdown(timeLock.remainingSeconds)}</span>
          </>
        ) : (
          'Execute'
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Execute Transaction</DialogTitle>
          <DialogDescription>
            Select custom priority fees and compute unit limits and execute transaction.
          </DialogDescription>
        </DialogHeader>
        {/* Error Display */}
        {errorMessage && (
          <div className="mb-4 rounded-lg border border-destructive/20 bg-destructive/10 p-3">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0 text-destructive" />
              <div className="text-sm text-destructive">
                <div className="mb-1 font-semibold">Transaction Failed</div>
                <div className="break-words">{errorMessage}</div>
              </div>
            </div>
          </div>
        )}

        <h3>Priority Fee (micro-lamports per compute unit)</h3>
        <Input
          type="number"
          min={0}
          step={1}
          placeholder="Priority Fee"
          onChange={(e) => {
            setPriorityFeeEdited(true);
            setPriorityFeeLamports(Number(e.target.value));
          }}
          value={priorityFeeLamports}
        />

        <h3>Minimum Compute Unit Budget</h3>
        <Input
          type="number"
          min={0}
          step={1}
          placeholder="Compute Unit Budget"
          onChange={(e) => setComputeUnitBudget(Number(e.target.value))}
          value={computeUnitBudget}
        />
        {payments && payments.length > 0 && <TokenPaymentList payments={payments} />}
        {payments === null && (
          <p className="text-sm text-destructive">Could not read who gets the tokens.</p>
        )}
        {member && usesMemberSignature && (
          <MemberSignatureWarning
            member={member.toBase58()}
            programs={signedPrograms}
            accepted={hasConsent}
            onAcceptedChange={(accepted) =>
              setConsent(accepted ? { member: member.toBase58(), programs: signedPrograms } : null)
            }
          />
        )}
        {member && !signedPrograms && (
          <p
            className={`text-sm ${signatureCheck.isError ? 'text-destructive' : 'text-muted-foreground'}`}
          >
            {signatureCheck.isError
              ? "Could not read this transaction, so it is not known if it uses your own wallet's signature. Close this dialog and try again."
              : "Checking if this proposal uses your own wallet's signature..."}
          </p>
        )}
        <Button
          variant={usesMemberSignature ? 'destructive' : 'default'}
          disabled={!isTransactionReady || !hasConsent}
          onClick={async () => {
            try {
              toast.promise(executeTransaction, {
                id: 'transaction',
                loading: 'Preparing transaction...',
                success: (result) => {
                  // Handle the success result properly
                  if (result?.message) {
                    return result.message;
                  }
                  return 'Transaction executed successfully!';
                },
                error: (error) => {
                  // Extract the error message
                  const errorMessage = error?.message || error?.toString() || 'Transaction failed';

                  // Set error in dialog for persistent display
                  setErrorMessage(errorMessage);

                  // Log full error for debugging
                  console.error('Full error details:', error);

                  // Return a formatted error message for the toast
                  if (errorMessage.length > 200) {
                    // Truncate very long errors but keep the important parts
                    return errorMessage.substring(0, 200) + '...';
                  }
                  return errorMessage;
                },
              });
            } catch (error) {
              // Catch any errors that might escape the promise
              console.error('Uncaught error:', error);
            }
          }}
          className="mr-2"
        >
          {usesMemberSignature ? "Execute with my wallet's signature" : 'Execute'}
        </Button>
      </DialogContent>
    </Dialog>
  );
};

export default ExecuteButton;
