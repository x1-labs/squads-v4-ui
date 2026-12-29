'use client';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { useWallet } from '@solana/wallet-adapter-react';
import { useState } from 'react';
import { useWalletModal } from '@solana/wallet-adapter-react-ui';
import * as multisig from '@sqds/multisig';
import {
  AccountMeta,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
} from '@solana/web3.js';
import { toast } from 'sonner';
import { isPublickey } from '@/lib/isPublickey';
import { BPF_LOADER_UPGRADEABLE_ID, checkedProgramDataAddress } from '@/lib/programData';
import { SimplifiedProgramInfo } from '../hooks/useProgram';
import { useMultisigData } from '../hooks/useMultisigData';
import { useProposePermissions } from '../hooks/useProposePermissions';
import { DisabledReason } from './DisabledReason';
import { signSendAndConfirmV0 } from '../lib/transaction/signSendAndConfirm';
import { toastSteps } from '../lib/transaction/toastSteps';
import { proposedMessage, withProposal } from '../lib/transaction/proposalInstructions';
import { useQueryClient } from '@tanstack/react-query';

type ChangeUpgradeAuthorityInputProps = {
  programInfos: SimplifiedProgramInfo;
  transactionIndex: number;
};

const ChangeUpgradeAuthorityInput = ({
  programInfos,
  transactionIndex,
}: ChangeUpgradeAuthorityInputProps) => {
  const [newAuthority, setNewAuthority] = useState('');
  const wallet = useWallet();
  const walletModal = useWalletModal();
  const queryClient = useQueryClient();
  const { canInitiate, canVote, initiateReason } = useProposePermissions();
  const bigIntTransactionIndex = BigInt(transactionIndex);
  const { connection, multisigAddress, vaultIndex, programId, multisigVault } = useMultisigData();

  const changeUpgradeAuth = async () => {
    if (!wallet.publicKey) {
      walletModal.setVisible(true);
      return;
    }
    if (!multisigVault) {
      throw 'Multisig vault not found';
    }
    if (!multisigAddress) {
      throw 'Multisig not found';
    }

    const multisigPda = new PublicKey(multisigAddress);
    const vaultAddress = new PublicKey(multisigVault);

    const upgradeData = Buffer.alloc(4);
    upgradeData.writeInt32LE(4, 0);

    const keys: AccountMeta[] = [
      {
        pubkey: checkedProgramDataAddress(programInfos),
        isWritable: true,
        isSigner: false,
      },
      {
        pubkey: vaultAddress,
        isWritable: false,
        isSigner: true,
      },
      {
        pubkey: new PublicKey(newAuthority),
        isWritable: false,
        isSigner: false,
      },
    ];

    const blockhash = (await connection.getLatestBlockhash()).blockhash;

    const transactionMessage = new TransactionMessage({
      instructions: [
        new TransactionInstruction({
          programId: BPF_LOADER_UPGRADEABLE_ID,
          data: upgradeData,
          keys,
        }),
      ],
      payerKey: new PublicKey(vaultAddress),
      recentBlockhash: blockhash,
    });

    const transactionIndexBN = BigInt(transactionIndex);

    const multisigTransactionIx = multisig.instructions.vaultTransactionCreate({
      multisigPda: new PublicKey(multisigPda),
      creator: wallet.publicKey,
      ephemeralSigners: 0,
      // @ts-ignore
      transactionMessage,
      transactionIndex: transactionIndexBN,
      addressLookupTableAccounts: [],
      rentPayer: wallet.publicKey,
      vaultIndex: vaultIndex,
      programId: programId ? new PublicKey(programId) : multisig.PROGRAM_ID,
    });
    const proposalIxs = withProposal(multisigTransactionIx, {
      multisigPda: new PublicKey(multisigPda),
      creator: wallet.publicKey,
      transactionIndex: bigIntTransactionIndex,
      programId: programId ? new PublicKey(programId) : multisig.PROGRAM_ID,
      approve: canVote,
    });

    // Priority fee, sized compute budget, fresh blockhash, sign, then rebroadcast
    // until confirmed or expired. Throws with a message that says whether it landed.
    await signSendAndConfirmV0(connection, wallet, proposalIxs, {
      label: 'ChangeUpgradeAuthorityInput',
      onStep: toastSteps(),
    });
    await queryClient.invalidateQueries({ queryKey: ['transactions'] });
    await queryClient.invalidateQueries({ queryKey: ['multisig'] });
  };
  return (
    <div>
      <Input
        placeholder="New Program Authority"
        type="text"
        onChange={(e) => setNewAuthority(e.target.value)}
        className="mb-3"
      />
      <DisabledReason reason={initiateReason}>
        <Button
          onClick={() =>
            toast.promise(changeUpgradeAuth, {
              id: 'transaction',
              loading: 'Loading...',
              success: proposedMessage('Upgrade authority change proposed.', canVote),
              error: (e) => `Failed to propose: ${e}`,
            })
          }
          disabled={
            !canInitiate ||
            !programId ||
            !isPublickey(newAuthority) ||
            !isPublickey(programInfos.programAddress) ||
            !isPublickey(programInfos.authority) ||
            !isPublickey(programInfos.programDataAddress)
          }
        >
          Change Authority
        </Button>
      </DisabledReason>
    </div>
  );
};

export default ChangeUpgradeAuthorityInput;
