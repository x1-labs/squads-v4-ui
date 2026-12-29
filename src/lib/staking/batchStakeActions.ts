import { LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js';
import { BatchItemType } from '@/hooks/useBatchTransactions';
import { NativeSymbol } from '@/lib/network';
import {
  StakeAccountInfo,
  createDeactivateStakeInstruction,
  createWithdrawStakeInstruction,
  createMergeStakeInstruction,
  createStakeAccountWithSeedInstructions,
  createDelegateStakeInstruction,
  getCompatibleMergeAccounts,
  getCloseWithdrawLamports,
  isStakeCloseable,
} from '@/lib/staking/validatorStakeUtils';

type NewBatchItem = {
  type: BatchItemType;
  label: string;
  description: string;
  instructions: ReturnType<typeof createDeactivateStakeInstruction>[];
  vaultIndex: number;
};

/**
 * Get a human-readable label for a stake account, using validator metadata when available.
 */
export function getStakeAccountLabel(
  account: StakeAccountInfo,
  validatorMetadata?: Map<string, { name?: string }>
): string {
  if (account.delegatedValidator) {
    const name = validatorMetadata?.get(account.delegatedValidator)?.name;
    if (name) return name;
    return `${account.delegatedValidator.slice(0, 8)}...`;
  }
  return `${account.address.slice(0, 8)}...`;
}

function formatBalance(balance: number): string {
  return balance.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function shortAddress(address: string): string {
  return `${address.slice(0, 8)}...`;
}

export function buildUnstakeBatchItem(
  account: StakeAccountInfo,
  vaultAddress: PublicKey,
  vaultIndex: number,
  label: string,
  nativeSymbol: NativeSymbol
): NewBatchItem | null {
  // Only active/activating accounts can be deactivated. Re-deactivating an account
  // that is already deactivating/inactive fails on-chain with StakeError::AlreadyDeactivated
  // (custom error 0x2) and, because a VaultTransaction executes atomically, reverts the
  // entire batched proposal. Skip such accounts so they never enter the batch.
  if (account.state !== 'active' && account.state !== 'activating') {
    return null;
  }

  return {
    type: 'unstake',
    label: `Unstake ${label}`,
    description: `${formatBalance(account.balance)} ${nativeSymbol} - ${shortAddress(account.address)}`,
    instructions: [createDeactivateStakeInstruction(new PublicKey(account.address), vaultAddress)],
    vaultIndex,
  };
}

export function buildWithdrawBatchItem(
  account: StakeAccountInfo,
  vaultAddress: PublicKey,
  vaultIndex: number,
  label: string,
  nativeSymbol: NativeSymbol
): NewBatchItem | null {
  // Only fully inactive accounts can be withdrawn in a batch. A 'deactivating' account
  // still holds effective (locked) stake, so any withdraw would exceed its withdrawable
  // (inactive) portion and fail on-chain — and because a VaultTransaction executes
  // atomically, that single failure reverts the whole proposal. Such partial withdrawals
  // must go through the single-withdraw dialog, which caps the amount at the
  // already-cooled-down portion.
  if (!isStakeCloseable(account)) {
    return null;
  }

  // Withdraw the FULL balance, which closes the account and reclaims the rent-exempt
  // reserve into the vault in one shot — no rent stranded, no second signing round to
  // sweep dust later. This is valid precisely because the account is fully inactive
  // (effective stake 0); the pre-proposal simulation in submitBatchProposal verifies it
  // against live chain state before anyone signs, so a not-yet-cooled account does not
  // slip through. It cannot see lamports that someone sends to the account later: those
  // make the close, and with it the whole batch, revert.
  return {
    type: 'withdraw',
    label: `Withdraw & Close ${label}`,
    description: `${formatBalance(account.balance)} ${nativeSymbol} - ${shortAddress(account.address)} - can fail the batch if the balance changes`,
    instructions: [
      createWithdrawStakeInstruction(
        new PublicKey(account.address),
        vaultAddress,
        getCloseWithdrawLamports(account)
      ),
    ],
    vaultIndex,
  };
}

export function buildMergeBatchItem(
  destination: StakeAccountInfo,
  source: StakeAccountInfo,
  vaultAddress: PublicKey,
  vaultIndex: number,
  destinationLabel: string,
  nativeSymbol: NativeSymbol
): NewBatchItem {
  return {
    type: 'merge',
    label: `Merge into ${destinationLabel}`,
    description: `${formatBalance(source.balance)} ${nativeSymbol} from ${shortAddress(source.address)}`,
    instructions: [
      createMergeStakeInstruction(
        new PublicKey(destination.address),
        new PublicKey(source.address),
        vaultAddress
      ),
    ],
    vaultIndex,
  };
}

/**
 * Build merge batch items for a group of selected accounts.
 * Groups by validator+state, merges smaller accounts into the largest in each group.
 */
export function buildBulkMergeBatchItems(
  selectedAccounts: StakeAccountInfo[],
  vaultAddress: PublicKey,
  vaultIndex: number,
  nativeSymbol: NativeSymbol,
  validatorMetadata?: Map<string, { name?: string }>
): NewBatchItem[] {
  const groups = new Map<string, StakeAccountInfo[]>();
  for (const account of selectedAccounts) {
    const key = `${account.delegatedValidator || 'none'}-${account.state}`;
    const group = groups.get(key) || [];
    group.push(account);
    groups.set(key, group);
  }

  const items: NewBatchItem[] = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;

    const sorted = [...group].sort((a, b) => b.balance - a.balance);
    const destination = sorted[0];
    const destLabel = getStakeAccountLabel(destination, validatorMetadata);

    for (let i = 1; i < sorted.length; i++) {
      const source = sorted[i];
      const compatible = getCompatibleMergeAccounts(destination, [source]);
      if (compatible.length === 0) continue;
      items.push(
        buildMergeBatchItem(destination, source, vaultAddress, vaultIndex, destLabel, nativeSymbol)
      );
    }
  }

  return items;
}

/**
 * Build a batch item that creates a new stake account and delegates to a validator.
 */
export async function buildDelegateBatchItem(
  validatorVoteAddress: string,
  validatorName: string | undefined,
  amount: number,
  vaultAddress: PublicKey,
  vaultIndex: number,
  nativeSymbol: NativeSymbol
): Promise<NewBatchItem> {
  const lamports = Math.floor(amount * LAMPORTS_PER_SOL);
  const seed = `stake-${Date.now()}`.substring(0, 32);

  const { instructions: createInstructions, stakeAccount } =
    await createStakeAccountWithSeedInstructions(vaultAddress, seed, lamports);

  const delegateIx = createDelegateStakeInstruction(
    stakeAccount,
    vaultAddress,
    new PublicKey(validatorVoteAddress)
  );

  const label = validatorName || shortAddress(validatorVoteAddress);

  return {
    type: 'delegate',
    label: `Stake to ${label}`,
    description: `${formatBalance(amount)} ${nativeSymbol}`,
    instructions: [...createInstructions, delegateIx],
    vaultIndex,
  };
}

/**
 * Count how many merge operations would result from a set of selected accounts.
 */
export function countMergeEligible(accounts: StakeAccountInfo[]): number {
  if (accounts.length < 2) return 0;
  const groups = new Map<string, number>();
  for (const a of accounts) {
    const key = `${a.delegatedValidator || 'none'}-${a.state}`;
    groups.set(key, (groups.get(key) || 0) + 1);
  }
  let count = 0;
  for (const size of groups.values()) {
    if (size >= 2) count += size - 1;
  }
  return count;
}
