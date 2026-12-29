import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../ui/dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Textarea } from '../ui/textarea';
import { useWallet } from '@solana/wallet-adapter-react';
import { useWalletModal } from '@solana/wallet-adapter-react-ui';
import { LAMPORTS_PER_SOL, PublicKey, TransactionMessage } from '@solana/web3.js';
import { createAssociatedTokenAccountIdempotentInstruction } from '@solana/spl-token';
import * as multisig from '@sqds/multisig';
import { toast } from 'sonner';
import { useMultisigData } from '@/hooks/useMultisigData';
import { useNativeSymbol } from '@/hooks/useNativeSymbol';
import { useStakePools } from '@/hooks/useStakePools';
import { useBalance, useMultisig } from '@/hooks/useServices';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { signSendAndConfirmV0 } from '@/lib/transaction/signSendAndConfirm';
import { toastSteps } from '@/lib/transaction/toastSteps';
import { proposedMessage, withProposal } from '@/lib/transaction/proposalInstructions';
import { useProposePermissions } from '@/hooks/useProposePermissions';
import { DisabledReason } from '@/components/DisabledReason';
import { createMemoInstruction } from '@/lib/utils/memoInstruction';
import { useStakePoolProgramId } from '@/hooks/useSettings';
import { askAboutSkippedTest } from '@/components/transactionQuestions';
import { testVaultInstructions } from '@/lib/transaction/simulateVaultInstructions';
import {
  createDepositSolInstruction,
  describeDepositSolSimulationError,
  minimumPoolTokensOut,
  quoteDepositSol,
} from '@/lib/staking/depositSol';
import { fetchDepositSolContext } from '@/lib/staking/depositSolContext';
import { formatTokenAmount, parseTokenAmount } from '@/lib/staking/withdrawSolMath';

const LAMPORT_DECIMALS = 9;

/** Thousands separators and at most 4 decimals, for display only. */
const displayAmount = (raw: bigint, decimals: number) =>
  Number(formatTokenAmount(raw, decimals)).toLocaleString(undefined, {
    maximumFractionDigits: 4,
    minimumFractionDigits: 0,
  });

export function DepositXntDialog() {
  const [isOpen, setIsOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [selectedPool, setSelectedPool] = useState('');
  const [memo, setMemo] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const wallet = useWallet();
  const walletModal = useWalletModal();
  const {
    connection,
    programId: multisigProgramId,
    multisigAddress,
    vaultIndex,
  } = useMultisigData();
  const nativeSymbol = useNativeSymbol();
  const { data: stakePools, isLoading: poolsLoading } = useStakePools();
  const { data: solBalance } = useBalance();
  const { data: multisigInfo } = useMultisig();
  const queryClient = useQueryClient();
  const { canInitiate, canVote, initiateReason } = useProposePermissions();
  const { stakePoolProgramId } = useStakePoolProgramId();

  const lamports = parseTokenAmount(amount, LAMPORT_DECIMALS);
  const isAmountValid = lamports !== null && lamports > 0n;
  const exceedsBalance = isAmountValid && lamports > BigInt(solBalance ?? 0);
  const maxAmount = solBalance ? solBalance / LAMPORTS_PER_SOL : 0;

  const selectedPoolInfo = stakePools?.find((p) => p.address === selectedPool);

  const vaultAddress = multisigAddress
    ? multisig.getVaultPda({
        index: vaultIndex,
        multisigPda: new PublicKey(multisigAddress),
        programId: multisigProgramId ? new PublicKey(multisigProgramId) : multisig.PROGRAM_ID,
      })[0]
    : null;

  // The rate and the deposit fee are live pool state: re-read on open and while it stays open.
  const { data: depositContext, error: depositContextError } = useQuery({
    queryKey: ['stakePoolDepositContext', selectedPool, vaultAddress?.toBase58()],
    queryFn: () => fetchDepositSolContext(connection, new PublicKey(selectedPool), vaultAddress!),
    enabled: isOpen && !!selectedPool && !!vaultAddress,
    staleTime: 0,
    refetchInterval: 30000,
  });

  const quote =
    depositContext && isAmountValid ? quoteDepositSol(depositContext.pool, lamports) : null;
  const minimumOut = quote ? minimumPoolTokensOut(quote.poolTokens) : null;
  const depositFee = depositContext?.pool.solDepositFee;
  const depositFeePercent =
    depositFee && depositFee.denominator > 0n
      ? (Number(depositFee.numerator) / Number(depositFee.denominator)) * 100
      : 0;

  const handleDeposit = async () => {
    if (
      !wallet.publicKey ||
      !multisigAddress ||
      !vaultAddress ||
      !selectedPoolInfo ||
      !multisigInfo ||
      !lamports ||
      !minimumOut
    ) {
      return;
    }

    setIsSubmitting(true);
    try {
      const stakePoolAddress = new PublicKey(selectedPoolInfo.address);

      // Fresh accounts, but the minimum stays the one shown in the form, so a fee
      // raised since then fails the simulation instead of being accepted unseen.
      const ctx = await fetchDepositSolContext(connection, stakePoolAddress, vaultAddress);
      if (ctx.destinationProblem) {
        throw new Error(ctx.destinationProblem);
      }

      // Get the withdraw authority PDA
      const [withdrawAuthority] = PublicKey.findProgramAddressSync(
        [stakePoolAddress.toBuffer(), Buffer.from('withdraw')],
        new PublicKey(stakePoolProgramId)
      );

      const depositInstructions = [
        // Always included: it fails the whole deposit if the account exists but the
        // vault no longer owns it when the proposal executes.
        createAssociatedTokenAccountIdempotentInstruction(
          vaultAddress,
          ctx.destinationPoolAccount,
          vaultAddress,
          ctx.poolMint,
          ctx.tokenProgramId
        ),
        // For multisig vaults, the vault itself is the funding account
        createDepositSolInstruction({
          programId: new PublicKey(stakePoolProgramId),
          stakePool: stakePoolAddress,
          reserveStake: ctx.reserveStake,
          fundingAccount: vaultAddress, // Vault is the source of funds
          destinationPoolAccount: ctx.destinationPoolAccount,
          managerFeeAccount: ctx.managerFeeAccount,
          referralPoolAccount: ctx.destinationPoolAccount, // No referrer
          poolMint: ctx.poolMint,
          lamports,
          minimumPoolTokensOut: minimumOut,
          withdrawAuthority,
          depositAuthority: undefined,
          tokenProgramId: ctx.tokenProgramId,
        }),
      ];

      // Add memo instruction if provided
      const memoInstruction = createMemoInstruction(memo, vaultAddress);
      if (memoInstruction) {
        depositInstructions.push(memoInstruction);
      }

      // Simulate against live state before proposing, so a deposit the pool would
      // reject fails here instead of after the members have approved it.
      // If the simulation can't run (RPC hiccup), the member decides.
      await testVaultInstructions(connection, wallet.publicKey, depositInstructions, {
        describeError: describeDepositSolSimulationError,
        onSkipped: askAboutSkippedTest,
      });

      const blockhash = (await connection.getLatestBlockhash()).blockhash;

      // Create the transaction message for the vault
      const depositMessage = new TransactionMessage({
        instructions: depositInstructions,
        payerKey: vaultAddress,
        recentBlockhash: blockhash,
      });

      // Read after the test: its question can stay open while other proposals are created.
      const currentMultisig = await multisig.accounts.Multisig.fromAccountAddress(
        // @ts-ignore
        connection,
        new PublicKey(multisigAddress)
      );
      const transactionIndex = BigInt(Number(currentMultisig.transactionIndex) + 1);

      // Create multisig instructions
      // For multisig vault transactions, the vault needs to sign
      // Check if vault is a signer in any of the instructions
      let vaultNeedsToSign = false;
      depositInstructions.forEach((ix) => {
        ix.keys.forEach((key: any) => {
          if (key.isSigner && key.pubkey.equals(vaultAddress)) {
            vaultNeedsToSign = true;
          }
        });
      });

      const multisigTransactionIx = multisig.instructions.vaultTransactionCreate({
        multisigPda: new PublicKey(multisigAddress),
        creator: wallet.publicKey,
        ephemeralSigners: vaultNeedsToSign ? 1 : 0,
        // @ts-ignore - Type mismatch between @solana/web3.js versions
        transactionMessage: depositMessage,
        transactionIndex,
        addressLookupTableAccounts: [],
        rentPayer: wallet.publicKey,
        vaultIndex,
        programId: multisigProgramId ? new PublicKey(multisigProgramId) : multisig.PROGRAM_ID,
      });

      const proposalIxs = withProposal(multisigTransactionIx, {
        multisigPda: new PublicKey(multisigAddress),
        creator: wallet.publicKey,
        transactionIndex,
        programId: multisigProgramId ? new PublicKey(multisigProgramId) : multisig.PROGRAM_ID,
        approve: canVote,
      });

      // Create and send transaction
      // Priority fee, sized compute budget, fresh blockhash, sign, then rebroadcast
      // until confirmed or expired. Throws with a message that says whether it landed.
      await signSendAndConfirmV0(connection, wallet, proposalIxs, {
        label: 'DepositXntDialog',
        onStep: toastSteps({ confirming: 'Confirming stake transaction...' }, 'stake-transaction'),
      });

      toast.success(
        proposedMessage(
          `Successfully proposed staking ${formatTokenAmount(lamports, LAMPORT_DECIMALS)} ${nativeSymbol} to ${selectedPoolInfo.name}.`,
          canVote
        ),
        {
          id: 'stake-transaction',
        }
      );

      // Reset form and close dialog
      setAmount('');
      setSelectedPool('');
      setMemo('');
      setIsOpen(false);

      await queryClient.invalidateQueries({ queryKey: ['transactions'] });
      await queryClient.invalidateQueries({ queryKey: ['multisig'] });
      await queryClient.invalidateQueries({ queryKey: ['stakePools'] });
      await queryClient.invalidateQueries({ queryKey: ['stakePoolDepositContext'] });
    } catch (error) {
      console.error('Error creating stake transaction:', error);
      toast.error(`Failed to stake: ${error instanceof Error ? error.message : 'Unknown error'}`, {
        id: 'stake-transaction',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DisabledReason reason={initiateReason}>
        <DialogTrigger asChild>
          <Button
            variant="default"
            disabled={!canInitiate}
            onClick={(e) => {
              if (!wallet.publicKey) {
                e.preventDefault();
                walletModal.setVisible(true);
                return;
              }
              setIsOpen(true);
            }}
          >
            Stake
          </Button>
        </DialogTrigger>
      </DisabledReason>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>Stake {nativeSymbol}</DialogTitle>
          <DialogDescription>
            Stake to earn rewards. Select a pool and enter the amount to stake.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 pt-4">
          <div className="space-y-2">
            <Label>Available Balance</Label>
            <div className="text-2xl font-bold">
              {maxAmount.toLocaleString(undefined, {
                maximumFractionDigits: 4,
                minimumFractionDigits: 0,
              })}{' '}
              {nativeSymbol}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="pool">Select Stake Pool</Label>
            <Select value={selectedPool} onValueChange={setSelectedPool}>
              <SelectTrigger id="pool">
                <SelectValue placeholder="Choose a stake pool" />
              </SelectTrigger>
              <SelectContent>
                {poolsLoading ? (
                  <SelectItem value="loading" disabled>
                    Loading pools...
                  </SelectItem>
                ) : stakePools && stakePools.length > 0 ? (
                  stakePools.map((pool) => (
                    <SelectItem key={pool.address} value={pool.address}>
                      <span>{pool.name}</span>
                    </SelectItem>
                  ))
                ) : (
                  <SelectItem value="none" disabled>
                    No pools available
                  </SelectItem>
                )}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="amount">Amount to Stake</Label>
            <Input
              id="amount"
              type="number"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              max={maxAmount}
              step="0.01"
            />
            {amount && !isAmountValid && (
              <p className="text-sm text-destructive">Please enter a valid amount</p>
            )}
            {exceedsBalance && <p className="text-sm text-destructive">Insufficient balance</p>}
            {depositContextError && (
              <p className="text-sm text-destructive">
                Could not load pool state: {(depositContextError as Error).message}
              </p>
            )}
            {depositContext?.destinationProblem && (
              <p className="text-sm text-destructive">{depositContext.destinationProblem}</p>
            )}
            {quote?.poolTokens === 0n && (
              <p className="text-sm text-destructive">
                The pool would give no pool tokens for this amount.
              </p>
            )}
            {depositContext && quote && !!minimumOut && (
              <div className="text-sm text-muted-foreground">
                <p>
                  The vault receives ≈ {displayAmount(quote.poolTokens, depositContext.decimals)}{' '}
                  pool tokens after a{' '}
                  {depositFeePercent.toLocaleString(undefined, { maximumFractionDigits: 4 })}%
                  deposit fee.
                </p>
                <p>
                  The deposit fails if the pool would give fewer than{' '}
                  {displayAmount(minimumOut, depositContext.decimals)} when the proposal executes.
                </p>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="memo">Memo (optional)</Label>
            <Textarea
              id="memo"
              placeholder="Add a note about this stake transaction..."
              value={memo}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setMemo(e.target.value)}
              className="resize-none"
              rows={2}
            />
          </div>

          <Button
            className="w-full"
            onClick={handleDeposit}
            disabled={
              !minimumOut || exceedsBalance || !!depositContext?.destinationProblem || isSubmitting
            }
          >
            {isSubmitting ? 'Creating Proposal...' : 'Propose Stake Transaction'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
