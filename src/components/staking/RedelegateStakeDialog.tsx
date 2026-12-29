import React, { useState } from 'react';
import { PublicKey, TransactionMessage, TransactionInstruction } from '@solana/web3.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useMultisigData } from '@/hooks/useMultisigData';
import { useProposePermissions } from '@/hooks/useProposePermissions';
import { DisabledReason } from '@/components/DisabledReason';
import { useWallet } from '@solana/wallet-adapter-react';
import { useWalletModal } from '@solana/wallet-adapter-react-ui';
import { useQueryClient } from '@tanstack/react-query';
import * as multisig from '@sqds/multisig';
import {
  createDelegateStakeInstruction,
  validateVoteAccount,
} from '@/lib/staking/validatorStakeUtils';
import { StakeAccountInfo as StakeAccountData } from '@/lib/staking/validatorStakeUtils';
import { isPublickey } from '@/lib/isPublickey';
import { toast } from 'sonner';
import { signSendAndConfirmV0 } from '@/lib/transaction/signSendAndConfirm';
import { toastSteps } from '@/lib/transaction/toastSteps';
import { proposedMessage, withProposal } from '@/lib/transaction/proposalInstructions';
import { addMemoToInstructions } from '@/lib/utils/memoInstruction';
import { RefreshCw } from 'lucide-react';
import { StakeAccountDisplay } from './StakeAccountDisplay';

type RedelegateStakeDialogProps = {
  stakeAccounts: StakeAccountData[];
  vaultIndex?: number;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  preSelectedAccount?: StakeAccountData;
};

export function RedelegateStakeDialog({
  stakeAccounts,
  vaultIndex = 0,
  isOpen: externalIsOpen,
  onOpenChange: externalOnOpenChange,
  preSelectedAccount,
}: RedelegateStakeDialogProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = externalIsOpen !== undefined ? externalIsOpen : internalOpen;
  const setOpen = externalOnOpenChange || setInternalOpen;

  const selectedStakeAccount = preSelectedAccount?.address || '';
  const [validatorVoteAccount, setValidatorVoteAccount] = useState(
    preSelectedAccount?.delegatedValidator || ''
  );
  const [memo, setMemo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { connection, programId, multisigAddress } = useMultisigData();
  const { canInitiate, canVote, initiateReason } = useProposePermissions();
  const wallet = useWallet();
  const walletModal = useWalletModal();
  const queryClient = useQueryClient();

  // Filter for accounts that can be re-delegated (inactive state - fully deactivated)
  // These accounts may still have a delegatedValidator field from their previous delegation
  const undelegatedAccounts = stakeAccounts.filter((account) => account.state === 'inactive');

  if (undelegatedAccounts.length === 0 && !preSelectedAccount) {
    return null;
  }

  const handleSubmit = async () => {
    if (!selectedStakeAccount || !validatorVoteAccount) {
      setError('Please enter a validator address');
      return;
    }

    if (!wallet.publicKey) {
      walletModal.setVisible(true);
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);

      // Validate the validator vote account
      if (!isPublickey(validatorVoteAccount)) {
        setError('Invalid validator vote account address');
        return;
      }
      const validatorPubkey = new PublicKey(validatorVoteAccount);
      const validationError = await validateVoteAccount(connection, validatorPubkey);
      if (validationError) {
        setError(validationError);
        return;
      }

      const stakeAccountPubkey = new PublicKey(selectedStakeAccount);

      // Get vault PDA
      const vaultPda = multisig.getVaultPda({
        index: vaultIndex,
        multisigPda: new PublicKey(multisigAddress!),
        programId: programId ? new PublicKey(programId) : multisig.PROGRAM_ID,
      })[0];

      // Create delegate instruction
      const delegateInstruction = createDelegateStakeInstruction(
        stakeAccountPubkey,
        vaultPda,
        validatorPubkey
      );

      const instructions: TransactionInstruction[] = [delegateInstruction];
      addMemoToInstructions(instructions, memo, vaultPda);

      const multisigInfo = await multisig.accounts.Multisig.fromAccountAddress(
        // @ts-ignore
        connection,
        new PublicKey(multisigAddress!)
      );

      const blockhash = (await connection.getLatestBlockhash()).blockhash;

      const stakeMessage = new TransactionMessage({
        instructions,
        payerKey: vaultPda,
        recentBlockhash: blockhash,
      });

      const transactionIndex = Number(multisigInfo.transactionIndex) + 1;
      const transactionIndexBN = BigInt(transactionIndex);

      const multisigTransactionIx = multisig.instructions.vaultTransactionCreate({
        multisigPda: new PublicKey(multisigAddress!),
        creator: wallet.publicKey,
        ephemeralSigners: 0,
        // @ts-ignore
        transactionMessage: stakeMessage,
        transactionIndex: transactionIndexBN,
        addressLookupTableAccounts: [],
        rentPayer: wallet.publicKey,
        vaultIndex: vaultIndex,
        programId: programId ? new PublicKey(programId) : multisig.PROGRAM_ID,
      });

      const proposalIxs = withProposal(multisigTransactionIx, {
        multisigPda: new PublicKey(multisigAddress!),
        creator: wallet.publicKey,
        transactionIndex: transactionIndexBN,
        programId: programId ? new PublicKey(programId) : multisig.PROGRAM_ID,
        approve: canVote,
      });

      // Priority fee, sized compute budget, fresh blockhash, sign, then rebroadcast
      // until confirmed or expired. Throws with a message that says whether it landed.
      await signSendAndConfirmV0(connection, wallet, proposalIxs, {
        label: 'RedelegateStakeDialog',
        onStep: toastSteps(),
      });

      toast.success(proposedMessage('Re-delegation proposed.', canVote), { id: 'transaction' });
      setOpen(false);
      setValidatorVoteAccount('');
      setMemo('');
      await queryClient.invalidateQueries({ queryKey: ['transactions'] });
      await queryClient.invalidateQueries({ queryKey: ['multisig'] });
      await queryClient.invalidateQueries({ queryKey: ['stakeAccounts'] });
    } catch (err: any) {
      console.error('Error re-delegating stake:', err);
      toast.error(err.message || 'Failed to re-delegate stake', { id: 'transaction' });
      setError(err.message || 'Failed to re-delegate stake');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {externalIsOpen === undefined && (
        <DisabledReason reason={initiateReason}>
          <DialogTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="h-9"
              disabled={!canInitiate}
              onClick={(e) => {
                if (!wallet.publicKey) {
                  e.preventDefault();
                  walletModal.setVisible(true);
                  return;
                } else {
                  setOpen(true);
                }
              }}
            >
              <RefreshCw className="mr-2 h-4 w-4" />
              Re-delegate
            </Button>
          </DialogTrigger>
        </DisabledReason>
      )}
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Restake</DialogTitle>
          <DialogDescription>
            Restake an undelegated stake account to a new validator.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-4">
          {/* Account Info - No Selection Needed */}
          {preSelectedAccount && <StakeAccountDisplay account={preSelectedAccount} />}
          <div className="space-y-2">
            <Label htmlFor="validator">Validator Vote Account</Label>
            <Input
              id="validator"
              placeholder="Enter validator vote account address"
              value={validatorVoteAccount}
              onChange={(e) => setValidatorVoteAccount(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="memo">Memo (optional)</Label>
            <Input
              id="memo"
              placeholder="Add a memo to this transaction"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
            />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          {initiateReason && <p className="text-sm text-destructive">{initiateReason}</p>}
        </div>
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={() => setOpen(false)} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={
              isSubmitting || !canInitiate || !selectedStakeAccount || !validatorVoteAccount
            }
          >
            {isSubmitting ? 'Re-delegating...' : 'Re-delegate'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
