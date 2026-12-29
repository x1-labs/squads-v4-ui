import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useState } from 'react';
import * as multisig from '@sqds/multisig';
import { useWallet } from '@solana/wallet-adapter-react';
import {
  PublicKey,
  TransactionMessage,
  TransactionInstruction,
  LAMPORTS_PER_SOL,
} from '@solana/web3.js';
import { useWalletModal } from '@solana/wallet-adapter-react-ui';
import { toast } from 'sonner';
import { useMultisigData } from '@/hooks/useMultisigData';
import { useNativeSymbol } from '@/hooks/useNativeSymbol';
import { useQueryClient } from '@tanstack/react-query';
import { useProposePermissions } from '@/hooks/useProposePermissions';
import { DisabledReason } from '@/components/DisabledReason';
import { signSendAndConfirmV0 } from '@/lib/transaction/signSendAndConfirm';
import { toastSteps } from '@/lib/transaction/toastSteps';
import { proposedMessage, withProposal } from '@/lib/transaction/proposalInstructions';
import { addMemoToInstructions } from '@/lib/utils/memoInstruction';
import {
  createWithdrawStakeInstruction,
  getCloseWithdrawLamports,
} from '@/lib/staking/validatorStakeUtils';
import { StakeAccountInfo as StakeAccountData } from '@/lib/staking/validatorStakeUtils';
import {
  closesAccount,
  fetchExactLamports,
  lamportsToInput,
  toLamports,
} from '@/lib/staking/withdrawCheck';
import {
  simulateVaultInstructions,
  describeVaultSimulationError,
} from '@/lib/transaction/simulateVaultInstructions';
import { useValidatorsMetadata } from '@/hooks/useValidatorMetadata';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { formatNativeAmountCompact } from '@/lib/utils/formatters';
import { AlertCircle, Wallet, ArrowDown } from 'lucide-react';
import { StakeAccountDisplay } from './StakeAccountDisplay';

type WithdrawStakeDialogProps = {
  stakeAccounts?: StakeAccountData[];
  vaultIndex?: number;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  preSelectedAccount?: StakeAccountData;
};

export function WithdrawStakeDialog({
  stakeAccounts = [],
  vaultIndex = 0,
  isOpen: externalIsOpen,
  onOpenChange: externalOnOpenChange,
  preSelectedAccount,
}: WithdrawStakeDialogProps) {
  const [internalIsOpen, setInternalIsOpen] = useState(false);
  const isOpen = externalIsOpen !== undefined ? externalIsOpen : internalIsOpen;
  const setIsOpen = externalOnOpenChange || setInternalIsOpen;
  const closeDialog = () => setIsOpen(false);

  const wallet = useWallet();
  const walletModal = useWalletModal();
  const [selectedAccount, setSelectedAccount] = useState<string>(preSelectedAccount?.address || '');
  const [amount, setAmount] = useState<string>('');
  const [memo, setMemo] = useState('');
  const { connection, programId, multisigAddress } = useMultisigData();
  const nativeSymbol = useNativeSymbol();
  const queryClient = useQueryClient();
  const { canInitiate, canVote, initiateReason } = useProposePermissions();

  // All stake accounts can potentially have withdrawals
  // Active accounts can withdraw excess, inactive can withdraw all
  const withdrawableAccounts = stakeAccounts;

  // Get unique validator addresses for metadata
  const validatorAddresses = [
    ...withdrawableAccounts.map((account) => account.delegatedValidator),
    preSelectedAccount?.delegatedValidator,
  ].filter((v): v is string => !!v);

  const { data: validatorMetadata } = useValidatorsMetadata(validatorAddresses);

  const selectedAccountInfo =
    preSelectedAccount || withdrawableAccounts.find((acc) => acc.address === selectedAccount);

  // Calculate max withdrawable based on account state with safe buffer
  // Based on Solana stake program validation:
  // - lamports_and_reserve = lamports + reserve
  // - if is_staked && lamports_and_reserve > stake_account.get_lamports() => error
  // - if not full withdrawal && lamports_and_reserve > stake_account.get_lamports() => error
  let maxWithdrawable = 0;

  const SAFETY_BUFFER_PERCENT = 0.01; // 1% safety buffer to prevent edge cases

  if (selectedAccountInfo) {
    const totalBalance = selectedAccountInfo.balance;
    if (selectedAccountInfo.state === 'inactive') {
      // A fully inactive account can withdraw its ENTIRE balance, which closes the
      // account and reclaims the rent-exempt reserve into the vault in one shot. This
      // is valid precisely because the effective stake is 0 (that's what 'inactive'
      // means); the pre-submit simulation verifies it against live chain state before
      // the proposal is created, so a not-yet-cooled account never slips through.
      maxWithdrawable = totalBalance;
    } else if (selectedAccountInfo.state === 'deactivating') {
      // Deactivating accounts can only withdraw the already-cooled inactive portion.
      const inactiveAmount = selectedAccountInfo.inactiveStake || 0;
      const safetyBuffer = inactiveAmount * SAFETY_BUFFER_PERCENT;
      maxWithdrawable = Math.max(0, inactiveAmount - safetyBuffer);
    }
  }

  const isInactive = selectedAccountInfo?.state === 'inactive';
  const balanceLamports = BigInt(selectedAccountInfo?.balanceLamports ?? 0);
  const reserveLamports = BigInt(
    Math.round((selectedAccountInfo?.rentExemptReserve ?? 0) * LAMPORTS_PER_SOL)
  );
  // The most an inactive account can pay out without closing.
  const maxLeavingReserve = isInactive ? balanceLamports - reserveLamports : 0n;

  const parsedAmount = parseFloat(amount);
  const typedLamports = toLamports(amount);

  // Exact ceiling for validation. Only a fully-inactive account
  // may withdraw its full balance (and thereby close), using exact integer lamports to
  // avoid float rounding at the close boundary. For every other state the ceiling is
  // maxWithdrawable (the cooled-down portion) — NOT the full balance.
  const maxWithdrawableExact =
    selectedAccountInfo && selectedAccountInfo.state === 'inactive'
      ? Number(BigInt(selectedAccountInfo.balanceLamports)) / LAMPORTS_PER_SOL
      : maxWithdrawable;

  const isAmountValid =
    !isNaN(parsedAmount) && parsedAmount > 0 && parsedAmount <= maxWithdrawableExact + 0.000000001; // Small tolerance for floating point precision
  // Only a fully-inactive account can close. The notice and the transaction both use this.
  const isClosingAccount =
    isInactive &&
    isAmountValid &&
    typedLamports !== null &&
    closesAccount(typedLamports, balanceLamports, reserveLamports);

  const withdrawStake = async () => {
    if (!wallet.publicKey || !multisigAddress || !selectedAccountInfo) {
      throw 'Wallet not connected or no account selected';
    }

    const vaultAddress = multisig.getVaultPda({
      index: vaultIndex,
      multisigPda: new PublicKey(multisigAddress),
      programId: programId ? new PublicKey(programId) : multisig.PROGRAM_ID,
    })[0];

    // Determine the exact lamports to withdraw.
    //   - close: withdraw the FULL balance, deallocating the account and reclaiming
    //     the rent-exempt reserve in one shot. The close path is gated on
    //     `lamports == balance` EXACTLY — an amount even one lamport short is treated
    //     as a partial withdraw and reverts for leaving < rent reserve — so we re-fetch
    //     the live balance and use exact integer lamports (never `float * 1e9`).
    //     Lamports that anyone sends to the account before the proposal executes
    //     break the match, and the proposal reverts.
    //   - partial: an explicit smaller amount. It still works if the balance rises.
    let lamports: bigint;

    if (isClosingAccount) {
      // Re-fetch the live balance, so the close amount matches it to the lamport.
      let freshBalance: bigint | null = getCloseWithdrawLamports(selectedAccountInfo);
      try {
        freshBalance = await fetchExactLamports(
          connection.rpcEndpoint,
          selectedAccountInfo.address
        );
      } catch (error) {
        console.error('Failed to fetch fresh lamports via raw RPC, using cached balance:', error);
      }
      if (freshBalance === null) throw 'This stake account no longer exists.';

      lamports = freshBalance; // closes the account (valid once fully inactive)
    } else {
      if (typedLamports === null) throw 'Invalid amount';
      lamports = typedLamports;
    }

    const withdrawInstruction = createWithdrawStakeInstruction(
      new PublicKey(selectedAccountInfo.address),
      vaultAddress,
      lamports
    );

    const instructions: TransactionInstruction[] = [withdrawInstruction];
    addMemoToInstructions(instructions, memo, vaultAddress);

    // Simulate against live chain state before creating the proposal, so a stake
    // that isn't actually closeable yet fails HERE — not as a revert after the
    // multisig members have already approved it. If the simulation can't run (RPC
    // hiccup), warn and proceed rather than block a withdrawal that would succeed.
    const simulation = await simulateVaultInstructions(connection, wallet.publicKey, instructions);
    if (!simulation.ok) {
      if (simulation.simulated) {
        throw describeVaultSimulationError(simulation);
      }
      console.warn(
        'Pre-proposal simulation could not run; proceeding without it:',
        simulation.error
      );
    }

    const multisigInfo = await multisig.accounts.Multisig.fromAccountAddress(
      // @ts-ignore
      connection,
      new PublicKey(multisigAddress)
    );

    const blockhash = (await connection.getLatestBlockhash()).blockhash;

    const withdrawMessage = new TransactionMessage({
      instructions,
      payerKey: vaultAddress,
      recentBlockhash: blockhash,
    });

    const transactionIndex = Number(multisigInfo.transactionIndex) + 1;
    const transactionIndexBN = BigInt(transactionIndex);

    const multisigTransactionIx = multisig.instructions.vaultTransactionCreate({
      multisigPda: new PublicKey(multisigAddress),
      creator: wallet.publicKey,
      ephemeralSigners: 0,
      // @ts-ignore
      transactionMessage: withdrawMessage,
      transactionIndex: transactionIndexBN,
      addressLookupTableAccounts: [],
      rentPayer: wallet.publicKey,
      vaultIndex: vaultIndex,
      programId: programId ? new PublicKey(programId) : multisig.PROGRAM_ID,
    });

    const proposalIxs = withProposal(multisigTransactionIx, {
      multisigPda: new PublicKey(multisigAddress),
      creator: wallet.publicKey,
      transactionIndex: transactionIndexBN,
      programId: programId ? new PublicKey(programId) : multisig.PROGRAM_ID,
      approve: canVote,
    });

    // Priority fee, sized compute budget, fresh blockhash, sign, then rebroadcast
    // until confirmed or expired. Throws with a message that says whether it landed.
    await signSendAndConfirmV0(connection, wallet, proposalIxs, {
      label: 'WithdrawStakeDialog',
      onStep: toastSteps(),
    });

    setSelectedAccount('');
    setAmount('');
    setMemo('');
    closeDialog();
    await queryClient.invalidateQueries({ queryKey: ['transactions'] });
    await queryClient.invalidateQueries({ queryKey: ['multisig'] });
    await queryClient.invalidateQueries({ queryKey: ['stakeAccounts'] });
  };

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      {externalIsOpen === undefined && (
        <DisabledReason reason={initiateReason}>
          <DialogTrigger asChild>
            <Button
              variant="outline"
              disabled={!canInitiate || stakeAccounts.length === 0}
              onClick={(e) => {
                if (!wallet.publicKey) {
                  e.preventDefault();
                  walletModal.setVisible(true);
                  return;
                } else {
                  setIsOpen(true);
                }
              }}
            >
              Withdraw
            </Button>
          </DialogTrigger>
        </DisabledReason>
      )}
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wallet className="h-5 w-5" />
            Withdraw Stake
          </DialogTitle>
          <DialogDescription>
            Withdraw {nativeSymbol} from stake accounts. Fully deactivated accounts can be closed.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Account Info - No Selection Needed */}
          {selectedAccountInfo && <StakeAccountDisplay account={selectedAccountInfo} />}

          {/* Account Details */}
          {selectedAccountInfo && (
            <div className="space-y-3 rounded-lg border bg-muted/50 p-4">
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="mb-1 text-xs text-muted-foreground">Status</p>
                  <p
                    className={`font-medium capitalize ${
                      selectedAccountInfo.state === 'active'
                        ? 'text-green-600'
                        : selectedAccountInfo.state === 'inactive'
                          ? 'text-gray-600'
                          : selectedAccountInfo.state === 'deactivating'
                            ? 'text-orange-600'
                            : 'text-yellow-600'
                    }`}
                  >
                    {selectedAccountInfo.state}
                  </p>
                </div>
                <div>
                  <p className="mb-1 text-xs text-muted-foreground">Total Balance</p>
                  <p
                    className="font-medium"
                    title={`${selectedAccountInfo.balance.toFixed(9)} ${nativeSymbol}`}
                  >
                    {formatNativeAmountCompact(
                      selectedAccountInfo.balance * LAMPORTS_PER_SOL,
                      nativeSymbol
                    )}
                  </p>
                </div>
                {selectedAccountInfo.activeStake !== undefined &&
                  selectedAccountInfo.activeStake > 0 && (
                    <div>
                      <p className="mb-1 text-xs text-muted-foreground">Active Stake</p>
                      <p
                        className="font-medium"
                        title={`${selectedAccountInfo.activeStake.toFixed(9)} ${nativeSymbol}`}
                      >
                        {formatNativeAmountCompact(
                          selectedAccountInfo.activeStake * LAMPORTS_PER_SOL,
                          nativeSymbol
                        )}
                      </p>
                    </div>
                  )}
                <div>
                  <p className="mb-1 text-xs text-muted-foreground">Rent Reserve</p>
                  <p className="font-medium">
                    {selectedAccountInfo.rentExemptReserve.toFixed(4)} {nativeSymbol}
                  </p>
                </div>
              </div>

              {/* Withdrawable Amount Display */}
              <div className="border-t pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Max Withdrawable</span>
                  <span
                    className="text-lg font-semibold"
                    title={`${maxWithdrawable.toFixed(9)} ${nativeSymbol}`}
                  >
                    {formatNativeAmountCompact(maxWithdrawable * LAMPORTS_PER_SOL, nativeSymbol)}
                  </span>
                </div>
                {maxWithdrawable === 0 &&
                  (selectedAccountInfo.state === 'active' ||
                    selectedAccountInfo.state === 'activating') && (
                    <div className="mt-2 flex items-center gap-1 text-xs text-yellow-600">
                      <AlertCircle className="h-3 w-3" />
                      <span>Account balance too low for safe withdrawal</span>
                    </div>
                  )}
                {maxWithdrawable === 0 && selectedAccountInfo.state === 'deactivating' && (
                  <div className="mt-2 flex items-center gap-1 text-xs text-yellow-600">
                    <AlertCircle className="h-3 w-3" />
                    <span>Wait for deactivation to complete or account balance too low</span>
                  </div>
                )}
                {selectedAccountInfo.state === 'inactive' && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    💡 Withdrawing the full balance closes the account and returns the rent reserve
                    to the vault.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Amount Input */}
          <div className="space-y-2">
            <Label htmlFor="amount">Withdrawal Amount</Label>
            <div className="space-y-2">
              <Input
                id="amount"
                placeholder={maxWithdrawable > 0 ? `Enter amount` : 'No withdrawable amount'}
                type="number"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                disabled={!selectedAccount || maxWithdrawable === 0}
                className="text-lg"
              />
              {selectedAccountInfo && maxWithdrawable > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    // For inactive accounts, set the EXACT full balance (integer lamports,
                    // no float rounding) so the withdraw closes the account. For a
                    // deactivating account, only the already-cooled inactive portion is
                    // withdrawable.
                    if (
                      selectedAccountInfo.state === 'inactive' &&
                      selectedAccountInfo.balanceLamports
                    ) {
                      setAmount(lamportsToInput(getCloseWithdrawLamports(selectedAccountInfo)));
                    } else {
                      setAmount(
                        lamportsToInput(BigInt(Math.floor(maxWithdrawable * LAMPORTS_PER_SOL)))
                      );
                    }
                  }}
                  className="w-full"
                >
                  <span className="truncate">
                    {selectedAccountInfo.state === 'inactive' ? 'Withdraw All & Close' : 'Max'} •{' '}
                    {formatNativeAmountCompact(maxWithdrawable * LAMPORTS_PER_SOL, nativeSymbol)}
                  </span>
                </Button>
              )}
              {maxLeavingReserve > 0n && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setAmount(lamportsToInput(maxLeavingReserve))}
                  className="w-full"
                >
                  <span className="truncate">Withdraw All but the Rent Reserve</span>
                </Button>
              )}
            </div>

            {/* Validation Messages */}
            {amount && !isAmountValid && (
              <div className="flex items-center gap-1 text-xs text-red-500">
                <AlertCircle className="h-3 w-3" />
                <span>
                  Max withdrawable:{' '}
                  {formatNativeAmountCompact(maxWithdrawableExact * LAMPORTS_PER_SOL, nativeSymbol)}
                </span>
              </div>
            )}
            {selectedAccountInfo &&
              maxWithdrawable > 0 &&
              selectedAccountInfo.state === 'deactivating' && (
                <div className="mt-1 text-xs text-muted-foreground">
                  💡 Includes 1% safety buffer for deactivating stakes to prevent Solana validation
                  errors
                </div>
              )}
            {isClosingAccount && (
              <div className="flex items-center gap-2 rounded-lg bg-yellow-50 p-3 text-xs text-yellow-700 dark:bg-yellow-950/30 dark:text-yellow-400">
                <AlertCircle className="h-4 w-4 flex-shrink-0" />
                <div className="space-y-1">
                  <p>
                    This withdrawal will close the stake account and return all funds including
                    rent.
                  </p>
                  <p>
                    Closing needs the exact balance. If anyone sends lamports to the account before
                    the proposal executes, the proposal can fail, and you have to propose it again.
                    In a batch, all other actions fail with it. A withdrawal that leaves the rent
                    reserve does not have this problem.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Memo Input */}
          <div className="space-y-2">
            <Label htmlFor="memo">Memo (Optional)</Label>
            <Input
              id="memo"
              placeholder="Add a note for this withdrawal"
              type="text"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              maxLength={200}
            />
            {memo.length > 0 && (
              <p className="text-right text-xs text-muted-foreground">{memo.length}/200</p>
            )}
          </div>

          {initiateReason && <p className="text-xs text-red-500">{initiateReason}</p>}
          {/* Submit Button */}
          <Button
            onClick={() =>
              toast.promise(withdrawStake, {
                id: 'transaction',
                loading: 'Creating withdraw transaction...',
                success: proposedMessage('Withdraw proposed.', canVote),
                error: (e) => `Failed to propose: ${e}`,
              })
            }
            disabled={!canInitiate || !selectedAccountInfo || !isAmountValid}
            className="w-full"
            size="lg"
          >
            {isClosingAccount ? (
              <>
                <Wallet className="mr-2 h-4 w-4" />
                Withdraw & Close Account
              </>
            ) : (
              <>
                <ArrowDown className="mr-2 h-4 w-4" />
                Withdraw Stake
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
