import { Button } from './ui/button';
import { Input } from './ui/input';
import { useWallet } from '@solana/wallet-adapter-react';
import { useState, useEffect } from 'react';
import { useWalletModal } from '@solana/wallet-adapter-react-ui';
import { AlertCircle } from 'lucide-react';
import * as multisig from '@sqds/multisig';
import {
  AccountMeta,
  PublicKey,
  SYSVAR_CLOCK_PUBKEY,
  SYSVAR_RENT_PUBKEY,
  TransactionInstruction,
  TransactionMessage,
} from '@solana/web3.js';
import { toast } from 'sonner';
import { isPublickey } from '@/lib/isPublickey';
import { BPF_LOADER_UPGRADEABLE_ID, checkedProgramDataAddress } from '@/lib/programData';
import { parseBufferHeader } from '@/lib/programBuffer';
import { SimplifiedProgramInfo } from '../hooks/useProgram';
import { useMultisigData } from '../hooks/useMultisigData';
import { useProposePermissions } from '../hooks/useProposePermissions';
import { DisabledReason } from './DisabledReason';
import { useQueryClient } from '@tanstack/react-query';
import { signSendAndConfirmV0 } from '../lib/transaction/signSendAndConfirm';
import { toastSteps } from '../lib/transaction/toastSteps';
import { proposedMessage, withProposal } from '../lib/transaction/proposalInstructions';

type CreateProgramUpgradeInputProps = {
  programInfos: SimplifiedProgramInfo;
  transactionIndex: number;
};

const CreateProgramUpgradeInput = ({
  programInfos,
  transactionIndex,
}: CreateProgramUpgradeInputProps) => {
  const queryClient = useQueryClient();
  const { canInitiate, canVote, initiateReason } = useProposePermissions();
  const wallet = useWallet();
  const walletModal = useWalletModal();

  const [bufferAddress, setBufferAddress] = useState('');
  const [spillAddress, setSpillAddress] = useState('');
  const [bufferWarning, setBufferWarning] = useState<string | null>(null);
  const [checkingBuffer, setCheckingBuffer] = useState(false);

  const { connection, multisigAddress, vaultIndex, programId, multisigVault } = useMultisigData();

  const bigIntTransactionIndex = BigInt(transactionIndex);

  useEffect(() => {
    if (!isPublickey(bufferAddress) || !multisigVault) {
      setBufferWarning(null);
      return;
    }

    let cancelled = false;
    setCheckingBuffer(true);
    setBufferWarning(null);

    const checkBufferAuthority = async () => {
      try {
        const accountInfo = await connection.getAccountInfo(new PublicKey(bufferAddress));

        if (cancelled) return;

        const buffer = parseBufferHeader(accountInfo);
        if (buffer.kind === 'missing') {
          setBufferWarning('Buffer account not found on-chain.');
          return;
        }

        if (buffer.kind === 'notBuffer') {
          setBufferWarning('Account is not a BPF Loader buffer.');
          return;
        }

        if (buffer.authority === null) {
          setBufferWarning('Buffer has no authority set (immutable).');
          return;
        }

        const authority = new PublicKey(buffer.authority);
        const vaultAddress = new PublicKey(multisigVault);

        if (!authority.equals(vaultAddress)) {
          const shortAuth = `${authority.toBase58().slice(0, 8)}...${authority.toBase58().slice(-4)}`;
          setBufferWarning(
            `Buffer authority (${shortAuth}) does not match the multisig vault. ` +
              `Transfer it first:\n` +
              `solana program set-buffer-authority ${bufferAddress} --new-buffer-authority ${multisigVault}`
          );
        } else {
          setBufferWarning(null);
        }
      } catch {
        if (!cancelled) {
          setBufferWarning('Failed to verify buffer authority.');
        }
      } finally {
        if (!cancelled) {
          setCheckingBuffer(false);
        }
      }
    };

    checkBufferAuthority();

    return () => {
      cancelled = true;
    };
  }, [bufferAddress, multisigVault, connection]);

  const changeUpgradeAuth = async () => {
    if (!wallet.publicKey) {
      walletModal.setVisible(true);
      throw 'Wallet not connected';
    }
    if (!multisigVault) {
      throw 'Multisig vault not found';
    }
    if (!multisigAddress) {
      throw 'Multisig not found';
    }
    const vaultAddress = new PublicKey(multisigVault);
    const multisigPda = new PublicKey(multisigAddress);
    const upgradeData = Buffer.alloc(4);
    upgradeData.writeInt32LE(3, 0);

    const keys: AccountMeta[] = [
      {
        pubkey: checkedProgramDataAddress(programInfos),
        isWritable: true,
        isSigner: false,
      },
      {
        pubkey: new PublicKey(programInfos.programAddress),
        isWritable: true,
        isSigner: false,
      },
      {
        pubkey: new PublicKey(bufferAddress),
        isWritable: true,
        isSigner: false,
      },
      {
        pubkey: new PublicKey(spillAddress),
        isWritable: true,
        isSigner: false,
      },
      {
        pubkey: SYSVAR_RENT_PUBKEY,
        isWritable: false,
        isSigner: false,
      },
      {
        pubkey: SYSVAR_CLOCK_PUBKEY,
        isWritable: false,
        isSigner: false,
      },
      {
        pubkey: vaultAddress,
        isWritable: false,
        isSigner: true,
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
      multisigPda,
      creator: wallet.publicKey,
      ephemeralSigners: 0,
      // @ts-ignore
      transactionMessage,
      transactionIndex: transactionIndexBN,
      addressLookupTableAccounts: [],
      rentPayer: wallet.publicKey,
      vaultIndex: vaultIndex,
      programId,
    });
    const proposalIxs = withProposal(multisigTransactionIx, {
      multisigPda,
      creator: wallet.publicKey,
      transactionIndex: bigIntTransactionIndex,
      programId,
      approve: canVote,
    });

    // Priority fee, sized compute budget, fresh blockhash, sign, then rebroadcast
    // until confirmed or expired. Throws with a message that says whether it landed.
    await signSendAndConfirmV0(connection, wallet, proposalIxs, {
      label: 'CreateProgramUpgradeInput',
      onStep: toastSteps(),
    });
    await queryClient.invalidateQueries({ queryKey: ['transactions'] });
    await queryClient.invalidateQueries({ queryKey: ['multisig'] });
  };
  return (
    <div>
      <Input
        placeholder="Buffer Address"
        type="text"
        onChange={(e) => setBufferAddress(e.target.value)}
        className="mb-3"
      />
      <Input
        placeholder="Buffer Refund (Spill Address)"
        type="text"
        onChange={(e) => setSpillAddress(e.target.value)}
        className="mb-3"
      />
      {bufferWarning && (
        <div className="mb-3 rounded-lg border border-yellow-500/20 bg-yellow-500/10 p-3">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-yellow-500" />
            <div className="whitespace-pre-wrap text-sm text-yellow-500">{bufferWarning}</div>
          </div>
        </div>
      )}
      <DisabledReason reason={initiateReason}>
        <Button
          onClick={() =>
            toast.promise(changeUpgradeAuth, {
              id: 'transaction',
              loading: 'Loading...',
              success: proposedMessage('Program upgrade proposed.', canVote),
              error: (e) => `Failed to propose: ${e}`,
            })
          }
          disabled={
            !canInitiate ||
            !programId ||
            !isPublickey(bufferAddress) ||
            !isPublickey(spillAddress) ||
            !isPublickey(programInfos.programAddress) ||
            !isPublickey(programInfos.authority) ||
            !isPublickey(programInfos.programDataAddress) ||
            !!bufferWarning ||
            checkingBuffer
          }
        >
          Create upgrade
        </Button>
      </DisabledReason>
    </div>
  );
};

export default CreateProgramUpgradeInput;
