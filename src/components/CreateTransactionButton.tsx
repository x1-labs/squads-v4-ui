import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import * as bs58 from 'bs58';
import { Button } from './ui/button';
import { useMemo, useState } from 'react';
import * as multisig from '@sqds/multisig';
import { useWallet } from '@solana/wallet-adapter-react';
import { Message, PublicKey, TransactionInstruction } from '@solana/web3.js';
import { Input } from './ui/input';
import { toast } from 'sonner';
import { simulateEncodedTransaction } from '@/lib/transaction/simulateEncodedTransaction';
import { importTransaction } from '@/lib/transaction/importTransaction';
import { decodeAndDeserialize } from '@/lib/transaction/decodeAndDeserialize';
import { importProblem, reviewImport, storedMessage } from '@/lib/transaction/importReview';
import type { BalanceChange } from '@/lib/transaction/importReview';
import { useMultisigData } from '@/hooks/useMultisigData';
import invariant from 'invariant';
import { useQueryClient } from '@tanstack/react-query';
import { VaultSelector } from './VaultSelector';
import { useMultisig } from '@/hooks/useServices';
import { useProposePermissions } from '@/hooks/useProposePermissions';
import { proposedMessage } from '@/lib/transaction/proposalInstructions';
import { TransactionDecoder } from './TransactionDecoder';
import { OtherSignersAlert, SimulatedChanges, WrongVaultAlert } from './ImportReviewPanel';
import { Checkbox } from './ui/checkbox';

const CreateTransaction = () => {
  const wallet = useWallet();

  const [tx, setTx] = useState('');
  const [open, setOpen] = useState(false);

  const { connection, multisigAddress, vaultIndex, programId } = useMultisigData();
  const { data: multisigConfig } = useMultisig();
  const { canInitiate, canVote, initiateReason } = useProposePermissions();
  const queryClient = useQueryClient();

  // Check if this is a controlled multisig
  const isControlled =
    multisigConfig?.configAuthority &&
    multisigConfig.configAuthority.toBase58() !== '11111111111111111111111111111111';

  const walletAddress = wallet.publicKey?.toBase58();
  const vaultAddress =
    multisigAddress &&
    multisig
      .getVaultPda({ index: vaultIndex, multisigPda: new PublicKey(multisigAddress), programId })[0]
      .toBase58();

  const review = useMemo(() => {
    if (!tx || !vaultAddress) return null;
    try {
      const vault = new PublicKey(vaultAddress);
      const { message } = decodeAndDeserialize(tx);
      const signers = reviewImport(
        message,
        vault,
        walletAddress ? new PublicKey(walletAddress) : null
      );
      return { ...signers, problem: importProblem(signers), stored: storedMessage(message, vault) };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }, [tx, vaultAddress, walletAddress]);

  // Each choice and result counts only for the message, vault and wallet it was made for
  const reviewKey = [tx, vaultAddress, walletAddress].join('|');
  const [signersAcceptedFor, setSignersAcceptedFor] = useState<string | null>(null);
  const [approveFor, setApproveFor] = useState<string | null>(null);
  const [simulated, setSimulated] = useState<{ key: string; changes: BalanceChange[] } | null>(
    null
  );
  const approve = canVote && approveFor === reviewKey;
  const readable = review && !('error' in review) ? review : null;
  const canImport =
    !!readable &&
    !readable.problem &&
    (readable.otherSigners.length === 0 || signersAcceptedFor === reviewKey);

  const getSampleMessage = async () => {
    invariant(programId, 'Program ID not found');
    invariant(multisigAddress, 'Multisig address not found. Please create a multisig first.');
    invariant(wallet.publicKey, 'Wallet ID not found');
    let memo = 'Hello from Solana land!';
    const vaultAddress = multisig.getVaultPda({
      index: vaultIndex,
      multisigPda: new PublicKey(multisigAddress),
      programId: programId,
    })[0];

    const dummyMessage = Message.compile({
      instructions: [
        new TransactionInstruction({
          keys: [
            {
              pubkey: vaultAddress,
              isSigner: true,
              isWritable: true,
            },
          ],
          data: Buffer.from(memo, 'utf-8'),
          programId: new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'),
        }),
      ],
      payerKey: vaultAddress,
      recentBlockhash: (await connection.getLatestBlockhash()).blockhash,
    });

    const encoded = bs58.default.encode(dummyMessage.serialize());

    setTx(encoded);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen} modal={false}>
      <DialogTrigger
        className={`h-10 rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground ${!wallet || !wallet.publicKey ? `bg-primary/50 hover:bg-primary/50` : `hover:bg-primary/90`}`}
        disabled={!wallet || !wallet.publicKey}
      >
        Import Transaction
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Import Transaction</DialogTitle>
          <DialogDescription>
            Propose a transaction from a base58 encoded transaction message (not a transaction).
          </DialogDescription>
        </DialogHeader>

        {isControlled && (
          <div className="border-warning/50 bg-warning/10 rounded-lg border p-3">
            <div className="flex items-start gap-2">
              <svg
                className="text-warning mt-0.5 h-4 w-4"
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
              <div className="flex-1">
                <p className="text-warning text-sm font-medium">Controlled Multisig</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Configuration transactions are not supported for controlled multisigs. Only
                  regular vault transactions can be created.
                </p>
              </div>
            </div>
          </div>
        )}

        <div className={`flex items-center justify-between gap-2`}>
          <p>Using Vault Index:</p>
          <VaultSelector />
        </div>
        <Input
          placeholder="Paste base58 encoded transaction..."
          type="text"
          value={tx}
          onChange={(e) => setTx(e.target.value.trim())}
        />
        {review && 'error' in review && (
          <p className="break-words text-sm text-destructive">{review.error}</p>
        )}
        {readable?.problem && vaultAddress && (
          <WrongVaultAlert problem={readable.problem} payer={readable.payer} vault={vaultAddress} />
        )}
        {readable && !readable.problem && (
          <>
            {readable.otherSigners.length > 0 && (
              <OtherSignersAlert
                signers={readable.otherSigners}
                accepted={signersAcceptedFor === reviewKey}
                onAcceptedChange={(accepted) => setSignersAcceptedFor(accepted ? reviewKey : null)}
              />
            )}
            <div className="min-w-0 rounded-lg border border-border">
              <TransactionDecoder connection={connection} message={readable.stored} />
            </div>
            {simulated?.key === reviewKey && vaultAddress && (
              <SimulatedChanges
                changes={simulated.changes}
                vault={vaultAddress}
                wallet={walletAddress}
              />
            )}
            {canVote && (
              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  className="mt-0.5"
                  checked={approve}
                  onCheckedChange={(checked) => setApproveFor(checked === true ? reviewKey : null)}
                />
                <span>Also approve this proposal with my vote</span>
              </label>
            )}
          </>
        )}
        {initiateReason && <p className="text-xs text-red-500">{initiateReason}</p>}
        <div className="flex items-center justify-end gap-2">
          <Button
            variant="outline"
            disabled={!readable}
            onClick={() => {
              toast('Note: Simulations may fail on alt-SVM', {
                description: 'Please verify via an explorer before submitting.',
              });
              toast.promise(simulateEncodedTransaction(tx, connection, wallet), {
                id: 'simulation',
                loading: 'Building simulation...',
                success: (changes) => {
                  setSimulated({ key: reviewKey, changes });
                  return 'Simulation successful. See the changes in the dialog.';
                },
                error: (e) => {
                  return `${e}`;
                },
              });
            }}
          >
            Simulate
          </Button>
          {multisigAddress && (
            <Button
              disabled={!canInitiate || !canImport}
              onClick={() =>
                toast.promise(
                  importTransaction(
                    tx,
                    connection,
                    multisigAddress,
                    programId.toBase58(),
                    vaultIndex,
                    wallet,
                    approve
                  ).then(() =>
                    Promise.all([
                      queryClient.invalidateQueries({ queryKey: ['transactions'] }),
                      queryClient.invalidateQueries({ queryKey: ['multisig'] }),
                    ])
                  ),
                  {
                    id: 'transaction',
                    loading: 'Building transaction...',
                    success: () => {
                      setOpen(false);
                      setTx('');
                      return approve
                        ? 'Transaction proposed and approved with your vote.'
                        : proposedMessage('Transaction proposed without your vote.', false);
                    },
                    error: (e) => `Failed to propose: ${e}`,
                  }
                )
              }
            >
              Import
            </Button>
          )}
        </div>
        <button
          onClick={() => getSampleMessage()}
          disabled={!wallet || !wallet.publicKey}
          className="flex cursor-pointer justify-end text-xs text-stone-400 underline hover:text-stone-200"
        >
          Click to use a sample memo for testing
        </button>
      </DialogContent>
    </Dialog>
  );
};

export default CreateTransaction;
