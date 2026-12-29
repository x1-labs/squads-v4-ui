import { useState } from 'react';
import { PublicKey } from '@solana/web3.js';
import type { TransactionInstruction } from '@solana/web3.js';
import { Button } from './ui/button';
import * as multisig from '@sqds/multisig';
import { useWallet } from '@solana/wallet-adapter-react';
import { useWalletModal } from '@solana/wallet-adapter-react-ui';
import { toast } from 'sonner';
import { useMultisigData } from '@/hooks/useMultisigData';
import { useCanVote } from '@/hooks/useAccess';
import { useQueryClient } from '@tanstack/react-query';
import { describeSendError, signSendAndConfirm } from '../lib/transaction/signSendAndConfirm';
import { toastSteps } from '../lib/transaction/toastSteps';
import { approvalStep } from '../lib/transaction/batchPlan';
import { confirmTokenPayments, loadDestinationsToApprove } from '../lib/transaction/tokenPayments';
import { NEEDS_VOTE } from '../lib/transaction/proposalInstructions';
import { askAboutTokenPayments } from './transactionQuestions';
import { DisabledReason } from './DisabledReason';
import { UnreadPartsDialog } from './UnreadPartsDialog';

type ApproveButtonProps = {
  multisigPda: string;
  transactionIndex: number;
  proposalStatus: string;
  programId: string;
  /** What the page could not read, from `unreadParts`. Null until the page shows the contents. */
  unread: string[] | null;
};

const ApproveButton = ({
  multisigPda,
  transactionIndex,
  proposalStatus,
  programId,
  unread,
}: ApproveButtonProps) => {
  const wallet = useWallet();
  const walletModal = useWalletModal();
  const validKinds = ['Rejected', 'Approved', 'Executing', 'Executed', 'Cancelled'];
  const isKindValid = validKinds.includes(proposalStatus || 'None');
  const { connection } = useMultisigData();
  const queryClient = useQueryClient();
  const canVote = useCanVote();
  const [isAsking, setIsAsking] = useState(false);

  const approveProposal = async () => {
    console.log('[ApproveButton] Starting approval process', {
      multisigPda,
      transactionIndex,
      proposalStatus,
      wallet: wallet.publicKey?.toBase58(),
    });

    if (!wallet.publicKey) {
      walletModal.setVisible(true);
      throw new Error('Wallet not connected');
    }
    let bigIntTransactionIndex = BigInt(transactionIndex);
    const actualProgramId = programId ? new PublicKey(programId) : multisig.PROGRAM_ID;

    let signature;
    try {
      console.log('[ApproveButton] Building transaction');

      const instructions: TransactionInstruction[] = [];

      // A Squads batch can grow until its proposal is activated, so one that
      // this page showed as a draft is only activated here, never approved.
      const step = await approvalStep(transactionIndex, proposalStatus, {
        connection,
        multisigPda: new PublicKey(multisigPda),
        programId: actualProgramId,
        member: wallet.publicKey,
      });
      if (step === 'review') {
        throw new Error(
          'This batch changed after this page loaded. Nothing was sent. Wait a few seconds, reload the page and review the batch, then approve it.'
        );
      }
      const activateOnly = step === 'activate';

      // The page read the owners of the token accounts when it loaded. They can
      // have changed since, so read them again each time before the wallet asks.
      const destinations = activateOnly
        ? []
        : await loadDestinationsToApprove({
            connection,
            multisigPda: new PublicKey(multisigPda),
            transactionIndex,
            programId: actualProgramId,
          });
      const acceptedPayments = new Set<string>();
      const confirmPayments = () =>
        confirmTokenPayments(
          connection,
          destinations,
          (payments) => askAboutTokenPayments(payments, 'Approve'),
          acceptedPayments
        );
      await confirmPayments();

      if (proposalStatus === 'None' && !activateOnly) {
        const createProposalInstruction = multisig.instructions.proposalCreate({
          multisigPda: new PublicKey(multisigPda),
          creator: wallet.publicKey,
          isDraft: false,
          transactionIndex: bigIntTransactionIndex,
          rentPayer: wallet.publicKey,
          programId: actualProgramId,
        });
        instructions.push(createProposalInstruction);
      }
      if (proposalStatus == 'Draft' || activateOnly) {
        const activateProposalInstruction = multisig.instructions.proposalActivate({
          multisigPda: new PublicKey(multisigPda),
          member: wallet.publicKey,
          transactionIndex: bigIntTransactionIndex,
          programId: actualProgramId,
        });
        instructions.push(activateProposalInstruction);
      }
      if (!activateOnly) {
        const approveProposalInstruction = multisig.instructions.proposalApprove({
          multisigPda: new PublicKey(multisigPda),
          member: wallet.publicKey,
          transactionIndex: bigIntTransactionIndex,
          programId: actualProgramId,
        });
        instructions.push(approveProposalInstruction);
      }

      const [proposalPda] = multisig.getProposalPda({
        multisigPda: new PublicKey(multisigPda),
        transactionIndex: bigIntTransactionIndex,
        programId: actualProgramId,
      });

      // Simulates (failing before the wallet prompt with the program's error),
      // attaches a priced compute budget, signs, then rebroadcasts until the
      // signature confirms or the blockhash expires.
      signature = await signSendAndConfirm(connection, wallet, instructions, {
        writableAccounts: [proposalPda, new PublicKey(multisigPda)],
        label: 'ApproveButton',
        onStep: toastSteps(
          activateOnly
            ? {
                signing: 'Sign in your wallet to activate the batch. This does not approve it...',
                confirming: 'Confirming activation...',
              }
            : {
                signing: 'Approve in your wallet...',
                confirming: 'Confirming approval...',
              },
          'transaction',
          confirmPayments
        ),
      });

      // Invalidate all relevant queries to refresh data
      console.log('[ApproveButton] Invalidating queries');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['transactions'] }),
        queryClient.invalidateQueries({ queryKey: ['multisig'] }),
        queryClient.invalidateQueries({ queryKey: ['proposal'] }),
        queryClient.invalidateQueries({ queryKey: ['transaction-details'] }),
      ]);

      // Return success with signature
      console.log('[ApproveButton] Completed successfully', { step });
      return { success: true, signature, activateOnly };
    } catch (error: any) {
      console.error('[ApproveButton] Approval error:', error);
      console.error('[ApproveButton] Error stack:', error?.stack);

      throw new Error(describeSendError(error));
    }
  };

  const approve = () =>
    toast.promise(approveProposal, {
      id: 'transaction',
      loading: 'Preparing approval...',
      success: (result) => {
        if (result.activateOnly) {
          toast.info(
            'You have not approved this batch yet. Its contents can no longer change. Wait a few seconds, reload the page and review the batch, then approve it.',
            { duration: 30_000 }
          );
          return 'Batch activated.';
        }
        // Handle the success result properly
        if (result?.signature) {
          console.log('Approval successful with signature:', result.signature);
          return 'Proposal approved successfully!';
        }
        return 'Proposal approved.';
      },
      error: (error) => {
        // Extract error message properly
        const errorMessage = error?.message || error?.toString() || 'Failed to approve';

        // Log full error for debugging
        console.error('Full approval error:', error);

        // Return formatted error message
        if (errorMessage.length > 200) {
          return errorMessage.substring(0, 200) + '...';
        }
        return errorMessage;
      },
    });

  const disabledReason = () => {
    if (!canVote) return NEEDS_VOTE;
    return unread ? undefined : 'Wait until the contents of this proposal have loaded.';
  };

  return (
    <>
      <DisabledReason reason={disabledReason()}>
        <Button
          disabled={isKindValid || !canVote || !unread}
          onClick={() => (unread?.length ? setIsAsking(true) : approve())}
          className="h-8 px-3 text-sm"
          variant="default"
        >
          Approve
        </Button>
      </DisabledReason>
      {isAsking && unread && (
        <UnreadPartsDialog
          parts={unread}
          onClose={() => setIsAsking(false)}
          onApprove={() => {
            setIsAsking(false);
            approve();
          }}
        />
      )}
    </>
  );
};

export default ApproveButton;
