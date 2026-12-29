import { useMemo, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Connection, PublicKey } from '@solana/web3.js';
import { TransactionDecoder } from '@/components/TransactionDecoder';
import { ApprovalStatus } from '@/components/ApprovalStatus';
import { FullAddress, ProblemPanel } from '@/components/ProblemPanel';
import { useMultisigData } from '@/hooks/useMultisigData';
import { useMultisig } from '@/hooks/useServices';
import { Button } from '@/components/ui/button';
import { SplitButton } from '@/components/ui/split-button';
import ApproveButton from '@/components/ApproveButton';
import RejectButton from '@/components/RejectButton';
import ExecuteButton from '@/components/ExecuteButton';
import CancelButton from '@/components/CancelButton';
import { getDecoderInstance } from '@/lib/transaction/decoderInstance';
import { loadTransactionDetails } from '@/lib/transaction/transactionDetails';
import type { DecodedTransaction } from '@/lib/transaction/simpleDecoder';
import { unreadParts } from '@/lib/transaction/unread';
import { extractTransactionTags } from '@/lib/instructions/extractor';
import { TransactionTag } from '@/lib/instructions/types';
import { TransactionTagList } from '@/components/TransactionTag';
import { useWallet } from '@solana/wallet-adapter-react';
import { useAccess, useCanVote } from '@/hooks/useAccess';
import { useBatchApprovals } from '@/hooks/useBatchApprovals';
import { useBatchExecutes } from '@/hooks/useBatchExecutes';
import { useTimeLockStatus } from '@/hooks/useTimeLockStatus';
import { useBatchCancels } from '@/hooks/useBatchCancels';
import { isTransactionStale } from '@/lib/proposals';
import { toast } from 'sonner';

async function loadTags(
  connection: Connection,
  multisigPda: PublicKey,
  index: bigint,
  programId: PublicKey
): Promise<TransactionTag[]> {
  try {
    const decoder = getDecoderInstance(connection);
    const decoded = await decoder.decodeVaultTransaction(multisigPda, index, programId);
    if (decoded.error || decoded.instructions.length === 0) return [];
    return extractTransactionTags(decoded).tags;
  } catch (err) {
    console.debug('Failed to extract tags', err);
    return [];
  }
}

export default function TransactionDetailsPage() {
  const { transactionPda } = useParams<{ transactionPda: string }>();
  const navigate = useNavigate();
  const { rpcUrl, connection, programId, multisigAddress } = useMultisigData();
  const { data: multisigConfig } = useMultisig();
  const wallet = useWallet();
  const isMember = useAccess();
  const { addItem: addToBatchApproval, hasItem: isInBatchApproval, remainingSlots: remainingApprovalSlots } = useBatchApprovals();
  const { addItem: addToBatchExecute, hasItem: isInBatchExecute } = useBatchExecutes();
  const { addItem: addToBatchCancel, hasItem: isInBatchCancel } = useBatchCancels();
  const canVote = useCanVote();
  // What the decoder below shows. A member approves that, so there is nothing to
  // approve while it is null.
  const [shown, setShown] = useState<DecodedTransaction | null>(null);

  const multisigPda = useMemo(() => {
    return multisigAddress ? new PublicKey(multisigAddress) : null;
  }, [multisigAddress]);

  // Everything that decides what the page shows is in the key, so an answer for
  // another squad or transaction is never used here.
  const {
    data: details,
    error,
    isPending,
    refetch,
  } = useQuery({
    queryKey: [
      'transaction-details',
      multisigAddress,
      transactionPda,
      programId.toBase58(),
      rpcUrl,
    ],
    enabled: !!multisigPda && !!transactionPda,
    queryFn: async () => {
      const loaded = await loadTransactionDetails(
        connection,
        transactionPda!,
        multisigPda!,
        programId
      );
      if (loaded.status !== 'found') return loaded;
      // Batch transactions don't have tags extracted
      const tags =
        loaded.kind === 'batch'
          ? []
          : await loadTags(connection, multisigPda!, loaded.index, programId);
      return { ...loaded, tags };
    },
    // Votes change, so never open the page with the status from an earlier visit.
    gcTime: 0,
  });
  const { locked: isTimeLocked } = useTimeLockStatus(
    details?.status === 'found' ? details.proposal : null
  );

  // SquadGate renders this page only for a squad in the URL.
  if (!multisigPda || !multisigAddress) return null;

  if (isPending) {
    return (
      <div className="px-3 py-4 sm:container sm:mx-auto sm:py-8">
        <div className="text-center">
          <p className="mb-4 text-muted-foreground">Loading transaction details...</p>
        </div>
      </div>
    );
  }

  const backToList = (
    <Button variant="outline" onClick={() => navigate(`/${multisigAddress}/transactions`)}>
      Back to Transactions
    </Button>
  );
  const retryOrBack = (
    <>
      <Button onClick={() => refetch()}>Try again</Button>
      {backToList}
    </>
  );

  if (!details) {
    return (
      <ProblemPanel title="Could not read this transaction" actions={retryOrBack}>
        <p>The RPC request failed, so the content and the votes are unknown.</p>
        <p>
          Transaction: <FullAddress>{transactionPda}</FullAddress>
        </p>
        {error && <p className="break-words text-xs">{error.message}</p>}
      </ProblemPanel>
    );
  }

  if (details.status === 'missing') {
    return (
      <ProblemPanel title="Transaction not found" actions={retryOrBack}>
        <p>
          No account exists at <FullAddress>{transactionPda}</FullAddress>. The transaction may have
          been closed, or it may be on another network.
        </p>
      </ProblemPanel>
    );
  }

  if (details.status === 'other-squad') {
    return (
      <ProblemPanel title="This transaction belongs to another squad" actions={backToList}>
        <p>
          The link names one squad, but the transaction in it belongs to a different one. Do not
          trust this link.
        </p>
        <p>
          Squad in the link: <FullAddress>{multisigAddress}</FullAddress>
        </p>
        <p>
          Squad of the transaction: <FullAddress>{details.squad}</FullAddress>
        </p>
        <p>
          Transaction: <FullAddress>{transactionPda}</FullAddress>
        </p>
      </ProblemPanel>
    );
  }

  if (details.status === 'unreadable') {
    return (
      <ProblemPanel title="This address cannot be shown as a transaction" actions={backToList}>
        <p>{details.reason}</p>
        <p>
          Address: <FullAddress>{transactionPda}</FullAddress>
        </p>
      </ProblemPanel>
    );
  }

  const { index: transactionIndex, proposal, tags } = details;
  const isConfigTransaction = details.kind === 'config';

  const isStale =
    !!multisigConfig &&
    isTransactionStale(Number(multisigConfig.staleTransactionIndex), Number(transactionIndex));

  // Check if current user has already approved, rejected or cancelled
  const walletPubkeyStr = wallet.publicKey?.toBase58();
  const approvedListStr = proposal?.approved?.map(m => m.toBase58()) || [];
  const hasUserApproved = walletPubkeyStr ? approvedListStr.includes(walletPubkeyStr) : false;
  const hasUserRejected = proposal?.rejected?.some((member) =>
    wallet.publicKey ? member.equals(wallet.publicKey) : false
  );
  const hasUserCancelled = proposal?.cancelled?.some((member) =>
    wallet.publicKey ? member.equals(wallet.publicKey) : false
  );
  const hasUserTakenNegativeAction = hasUserRejected || hasUserCancelled;

  // Determine which action buttons to show. The program refuses approve/reject
  // on a stale proposal but allows cancel, and a stale Approved vault
  // transaction can still execute, so Cancel ignores staleness. Reject stays
  // available after approving: the program swaps the member's vote.
  const proposalStatus = proposal?.status.__kind || 'None';
  const showApprove =
    !isStale && !hasUserApproved && !hasUserTakenNegativeAction && ['None', 'Draft', 'Active'].includes(proposalStatus);
  const showReject =
    !isStale && !hasUserTakenNegativeAction && ['None', 'Draft', 'Active'].includes(proposalStatus);
  const showExecute = !isStale && !hasUserTakenNegativeAction && proposalStatus === 'Approved';
  const showCancel = !hasUserTakenNegativeAction && proposalStatus === 'Approved';

  const actualProgramId = programId.toBase58();
  const unread = shown && unreadParts(shown);

  const batchApprovalLabel = () => {
    if (!canVote) return 'Batch Approval (needs Vote permission)';
    if (isInBatchApproval(Number(transactionIndex))) return 'In Batch';
    if (!unread) return 'Batch Approval (still loading)';
    if (unread.length > 0) return 'Batch Approval (part of this could not be read)';
    return 'Batch Approval';
  };

  const handleAddToBatch = () => {
    const txIndex = Number(transactionIndex);
    const label = tags.length > 0
      ? tags.map(t => t.label).join(', ')
      : 'Transaction';

    const added = addToBatchApproval({
      transactionIndex: txIndex,
      proposalStatus: proposalStatus,
      label,
    });

    if (added) {
      toast.success(`Added #${txIndex} to batch approval`);
      navigate(`/${multisigAddress}/transactions`);
    } else if (isInBatchApproval(txIndex)) {
      toast.info('Already in batch');
    } else {
      toast.error('Batch is full');
    }
  };

  const handleAddToExecuteBatch = () => {
    const txIndex = Number(transactionIndex);
    const label = tags.length > 0
      ? tags.map(t => t.label).join(', ')
      : 'Transaction';

    const added = addToBatchExecute({
      transactionIndex: txIndex,
      label,
    });

    if (added) {
      navigate(`/${multisigAddress}/transactions`);
    } else {
      toast.error('Batch is full');
    }
  };

  const handleAddToCancelBatch = () => {
    const txIndex = Number(transactionIndex);
    const added = addToBatchCancel({
      multisigPda: multisigAddress,
      transactionIndex: txIndex,
      label: tags.length > 0 ? tags.map((t) => t.label).join(', ') : 'Transaction',
    });

    if (added) {
      toast.success(`Added #${txIndex} to batch cancel`);
      navigate(`/${multisigAddress}/transactions`);
    } else {
      toast.error('Batch is full');
    }
  };

  return (
    <div className="px-3 py-4 sm:container sm:mx-auto sm:py-8">
      {/* Header with tags on right */}
      <div className="mb-6">
        {/* Top row with back link and tags */}
        <div className="mb-4 flex items-start justify-between">
          <Link to={`/${multisigAddress}/transactions`} className="text-sm text-primary hover:underline">
            ← Back to Transactions
          </Link>
          {/* Tags on the right */}
          {tags.length > 0 && (
            <div className="flex max-w-xl flex-wrap items-center justify-end gap-2">
              <TransactionTagList tags={tags} size="sm" maxTags={10} showIcon={false} />
            </div>
          )}
        </div>

        {/* Main header content */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-xl font-bold text-foreground sm:text-2xl">Transaction Details</h1>
              {isStale && proposalStatus !== 'Executed' && proposalStatus !== 'Cancelled' && (
                <div className="flex items-center gap-1 rounded-md border border-yellow-500/20 bg-yellow-500/10 px-2 py-1 text-yellow-600 dark:text-yellow-500">
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                    />
                  </svg>
                  <span className="text-xs font-medium">Stale</span>
                </div>
              )}
            </div>
            <p className="mt-1 font-mono text-xs text-muted-foreground sm:text-sm">
              <span className="inline sm:hidden">
                {transactionPda?.slice(0, 8)}...{transactionPda?.slice(-8)}
              </span>
              <span className="hidden sm:inline">{transactionPda}</span>
            </p>
          </div>
          {wallet.connected && isMember && (
            <div className="flex flex-wrap gap-2">
              {showApprove && (
                <SplitButton
                  items={[{
                    label: batchApprovalLabel(),
                    onClick: handleAddToBatch,
                    // One transaction approves the whole batch, with no place to ask
                    // about a part that could not be read.
                    disabled:
                      !canVote ||
                      isInBatchApproval(Number(transactionIndex)) ||
                      unread?.length !== 0,
                  }]}
                >
                  <ApproveButton
                    multisigPda={multisigAddress}
                    transactionIndex={Number(transactionIndex)}
                    proposalStatus={proposalStatus}
                    programId={actualProgramId}
                    unread={unread}
                  />
                </SplitButton>
              )}
              {showReject && (
                <RejectButton
                  multisigPda={multisigAddress}
                  transactionIndex={Number(transactionIndex)}
                  proposalStatus={proposalStatus}
                  programId={actualProgramId}
                />
              )}
              {showExecute && (
                <SplitButton
                  items={[{
                    label: isInBatchExecute(Number(transactionIndex)) ? 'In Batch' : 'Batch Execute',
                    onClick: handleAddToExecuteBatch,
                    disabled: isTimeLocked || isInBatchExecute(Number(transactionIndex)),
                  }]}
                >
                  <ExecuteButton
                    multisigPda={multisigAddress}
                    transactionIndex={Number(transactionIndex)}
                    proposalStatus={proposalStatus}
                    proposal={proposal}
                    programId={actualProgramId}
                  />
                </SplitButton>
              )}
              {showCancel && (
                <SplitButton
                  variant="outline"
                  items={[{
                    label: !canVote
                      ? 'Batch Cancel (needs Vote permission)'
                      : isInBatchCancel(multisigAddress, Number(transactionIndex))
                        ? 'In Batch'
                        : 'Batch Cancel',
                    onClick: handleAddToCancelBatch,
                    disabled: !canVote || isInBatchCancel(multisigAddress, Number(transactionIndex)),
                  }]}
                >
                  <CancelButton
                    multisigPda={multisigAddress}
                    transactionIndex={Number(transactionIndex)}
                    proposalStatus={proposalStatus}
                    programId={actualProgramId}
                  />
                </SplitButton>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Stale Transaction Warning */}
      {isStale && proposalStatus !== 'Executed' && proposalStatus !== 'Cancelled' && (
        <div className="mb-6 rounded-lg border border-yellow-200 bg-yellow-50 p-4 dark:border-yellow-800 dark:bg-yellow-950/30">
          <div className="flex items-start gap-3">
            <svg
              className="mt-0.5 h-5 w-5 text-yellow-600 dark:text-yellow-400"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
              />
            </svg>
            <div>
              <h3 className="font-semibold text-yellow-800 dark:text-yellow-300">This transaction is stale</h3>
              {/* The program still executes a stale vault or batch transaction that
                  was approved first; a stale config transaction is refused. */}
              {proposalStatus === 'Approved' && !isConfigTransaction ? (
                <p className="mt-1 text-sm text-yellow-700 dark:text-yellow-400">
                  The multisig config has changed since this transaction was created, but it was
                  approved first, so it can still be executed. Cancel it if it should not run.
                </p>
              ) : (
                <p className="mt-1 text-sm text-yellow-700 dark:text-yellow-400">
                  The multisig config has changed since this transaction was created. It can no
                  longer be approved or executed and should be considered obsolete.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Proposal Status Card */}
      {proposal && (
        <div className="mb-6 rounded-lg border border-border bg-card p-4 sm:p-6">
          <h2 className="mb-4 text-lg font-semibold text-foreground">Approval Status</h2>
          <ApprovalStatus proposal={proposal} isStale={isStale || false} />
        </div>
      )}

      {/* Transaction Decoder */}
      <div className="rounded-lg border border-border bg-card">
        {/* A Squads batch can grow while its proposal is a draft. The status above
            refreshes in place, so once it leaves the draft, read the contents
            again: nobody may approve contents that this page did not show. */}
        <TransactionDecoder
          key={['None', 'Draft'].includes(proposalStatus) ? 'draft' : 'final'}
          connection={connection}
          multisigPda={multisigPda}
          transactionIndex={transactionIndex}
          programId={programId}
          proposalStatus={proposal ? proposalStatus : undefined}
          onShown={setShown}
        />
      </div>
    </div>
  );
}
