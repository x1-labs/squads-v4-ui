import {
  PublicKey,
  Connection,
  StakeProgram,
  SystemProgram,
  SYSVAR_CLOCK_PUBKEY,
  SYSVAR_STAKE_HISTORY_PUBKEY,
  VoteProgram,
  LAMPORTS_PER_SOL,
  Authorized,
  Lockup,
  TransactionInstruction,
} from '@solana/web3.js';
import {
  getStakeAccount,
  getStakeActivatingAndDeactivating,
  getStakeHistory,
} from '@anza-xyz/solana-rpc-get-stake-activation';

/**
 * Validates that an address is a vote account (owned by the Vote program).
 * Returns an error message if invalid, or null if valid.
 */
export async function validateVoteAccount(
  connection: Connection,
  address: PublicKey
): Promise<string | null> {
  try {
    const accountInfo = await connection.getAccountInfo(address);

    if (!accountInfo) {
      return 'Account not found. Please check the address.';
    }

    if (!accountInfo.owner.equals(VoteProgram.programId)) {
      return "This is not a vote account. Please use the validator's vote account address, not their identity address.";
    }

    return null; // Valid vote account
  } catch (error) {
    return 'Failed to validate vote account. Please check the address.';
  }
}

export interface StakeAccountInfo {
  address: string;
  balance: number;
  balanceLamports: string; // Exact lamports as a string — precise above 2^53, unlike a JS number
  delegated: number;
  state: 'activating' | 'active' | 'deactivating' | 'inactive';
  delegatedValidator?: string;
  activationEpoch?: number;
  deactivationEpoch?: number;
  rentExemptReserve: number;
  activeStake?: number;
  inactiveStake?: number;
  staker: string;
  withdrawer: string;
  /** Set only while the lockup is in force. */
  lockup?: StakeLockup;
}

/** While in force, a withdrawal needs the custodian's signature. */
export interface StakeLockup {
  /** Seconds. The lockup is in force until this time and `epoch` have both passed. */
  unixTimestamp: number;
  epoch: number;
  custodian: string;
}

/**
 * Whether the vault can withdraw from a listed account now. It is the staker of
 * every listed account, but the funds belong to the withdrawer.
 */
export function canVaultWithdraw(account: StakeAccountInfo): boolean {
  return account.withdrawer === account.staker && !account.lockup;
}

/**
 * Fetch exact lamports for a set of accounts as strings, keyed by base58 address.
 *
 * web3.js returns `lamports` as a JS number, which silently rounds above 2^53
 * (~9M native tokens). We read the raw JSON-RPC response and pull the integer `lamports`
 * tokens as strings so large balances stay exact — important because a stake
 * CLOSE must withdraw the balance to the lamport (an off-by-one becomes a
 * reverting partial withdrawal). `dataSlice` length 0 keeps the response tiny and
 * ensures the only `"lamports":` token per entry is the account's own balance.
 */
async function fetchPreciseLamports(
  connection: Connection,
  pubkeys: PublicKey[]
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const CHUNK = 100; // getMultipleAccounts caps at 100 addresses per request
  for (let i = 0; i < pubkeys.length; i += CHUNK) {
    const chunk = pubkeys.slice(i, i + CHUNK);
    try {
      const response = await fetch(connection.rpcEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'getMultipleAccounts',
          params: [
            chunk.map((p) => p.toBase58()),
            { encoding: 'base64', dataSlice: { offset: 0, length: 0 } },
          ],
        }),
      });
      const text = await response.text();
      const matches = [...text.matchAll(/"lamports":(\d+)/g)];
      // The value array is in request order with no data payload, so exactly one
      // lamports token per account. If the count doesn't line up (e.g. a null
      // account), skip this chunk so we never misalign an amount onto the wrong
      // account — callers fall back to the (imprecise) parsed value.
      if (matches.length === chunk.length) {
        chunk.forEach((p, idx) => map.set(p.toBase58(), matches[idx][1]));
      }
    } catch (error) {
      console.error('Failed to fetch precise lamports; large balances may be imprecise:', error);
    }
  }
  return map;
}

/** Epoch, time and stake history of the chain, read once for a whole list. */
interface StakeClock {
  epoch: number;
  unixTimestamp: number;
  stakeHistory: ReturnType<typeof getStakeHistory>;
}

const STAKE_CLOCK_KEYS = [SYSVAR_STAKE_HISTORY_PUBKEY, SYSVAR_CLOCK_PUBKEY];

/** Reads the two accounts of `STAKE_CLOCK_KEYS`. Throws when one is missing. */
function parseStakeClock([history, clock]: any[]): StakeClock {
  const time = clock?.data?.parsed?.info;
  if (!history || !time) throw new Error('Could not read the epoch and the stake history');
  return {
    epoch: Number(time.epoch),
    unixTimestamp: Number(time.unixTimestamp),
    stakeHistory: getStakeHistory({ value: history } as any),
  };
}

/** `getStakeActivation` from the activation package, on data that is already loaded. */
function computeActivation(account: any, { epoch, stakeHistory }: StakeClock) {
  const { stake, meta } = getStakeAccount({ value: account } as any);
  const { effective, activating, deactivating } = getStakeActivatingAndDeactivating(
    stake!.delegation,
    BigInt(epoch),
    stakeHistory
  );
  let status: StakeAccountInfo['state'] = 'inactive';
  if (deactivating > 0) status = 'deactivating';
  else if (activating > 0) status = 'activating';
  else if (effective > 0) status = 'active';
  return {
    status,
    active: effective,
    inactive: BigInt(account.lamports) - effective - meta.rentExemptReserve,
  };
}

function lockupInForce(lockup: any, clock: StakeClock): StakeLockup | undefined {
  const unixTimestamp = Number(lockup?.unixTimestamp ?? 0);
  const epoch = Number(lockup?.epoch ?? 0);
  if (unixTimestamp <= clock.unixTimestamp && epoch <= clock.epoch) return undefined;
  return { unixTimestamp, epoch, custodian: lockup.custodian };
}

/**
 * Never below zero: the reserve stored in an account can be higher than the rent
 * that applied when it was staked, and then the inactive part comes out negative.
 */
function toNative(lamports: bigint): number {
  return lamports > 0n ? Number(lamports) / LAMPORTS_PER_SOL : 0;
}

/** Null for an account that holds no stake (uninitialized). */
function toStakeAccountInfo(
  pubkey: PublicKey,
  account: any,
  clock: StakeClock,
  exactLamports?: string
): StakeAccountInfo | null {
  const parsed = account.data?.parsed;
  if (!parsed) throw new Error(`The RPC could not decode stake account ${pubkey.toBase58()}`);
  const { meta, stake } = parsed.info ?? {};
  const common = {
    address: pubkey.toBase58(),
    balance: account.lamports / LAMPORTS_PER_SOL,
    balanceLamports: exactLamports ?? String(account.lamports),
    rentExemptReserve: meta?.rentExemptReserve / LAMPORTS_PER_SOL,
    staker: meta?.authorized.staker,
    withdrawer: meta?.authorized.withdrawer,
    lockup: lockupInForce(meta?.lockup, clock),
  };

  if (parsed.type === 'initialized') return { ...common, delegated: 0, state: 'inactive' };
  if (parsed.type !== 'delegated') return null;

  const stakeActivation = computeActivation(account, clock);

  // Genesis/bootstrap stakes report activationEpoch = u64::MAX, which breaks the
  // activation math of the package and makes it report them as `inactive`
  // regardless of their real state. We correct that here.
  const isGenesisStake = stake.delegation.activationEpoch === U64_MAX_STR;
  const deactivationEpochStr = stake.delegation.deactivationEpoch;
  if (isGenesisStake && deactivationEpochStr === U64_MAX_STR) {
    // Not deactivated: a genesis stake is active from epoch 0.
    // (Forcing 'active' only when NOT deactivated avoids re-deactivating an
    // already-unstaked genesis stake, which fails with AlreadyDeactivated 0x2.)
    stake.delegation.activationEpoch = '0';
    stakeActivation.status = 'active';
    stakeActivation.active = BigInt(stake.delegation.stake);
    stakeActivation.inactive =
      BigInt(account.lamports) - stakeActivation.active - BigInt(meta.rentExemptReserve);
  } else if (
    isGenesisStake &&
    deactivationEpochStr &&
    clock.epoch <= Number(deactivationEpochStr)
  ) {
    // Deactivated, but we're still AT (or before) the deactivation epoch: the full
    // stake is still effective and only cools to 0 at deactivationEpoch + 1, so it
    // is DEACTIVATING, not inactive. The package mis-reports it as inactive
    // (activationEpoch = u64::MAX), so correct it — otherwise the UI offers a
    // withdraw/close that the chain would reject (short by the whole stake). Once
    // the current epoch > deactivationEpoch the stake has cooled and the package's
    // 'inactive' is correct, so we leave it alone.
    stakeActivation.status = 'deactivating';
    stakeActivation.active = BigInt(stake.delegation.stake);
    stakeActivation.inactive = BigInt(0);
  }

  return {
    ...common,
    delegated: stake.delegation.stake / LAMPORTS_PER_SOL,
    state: stakeActivation.status,
    delegatedValidator: stake.delegation.voter,
    // Epochs live on `stake.delegation`, not `stake` — and are u64 strings
    // (u64::MAX = "not deactivated"). Parse to numbers so callers can reason
    // about the deactivation cooldown.
    activationEpoch: parseEpoch(stake.delegation.activationEpoch),
    deactivationEpoch: parseEpoch(stake.delegation.deactivationEpoch),
    activeStake: toNative(stakeActivation.active),
    inactiveStake: toNative(stakeActivation.inactive),
  };
}

/** Offsets of the authorities in a stake account. */
const STAKER_OFFSET = 12;
const WITHDRAWER_OFFSET = 44;

/**
 * Stake accounts that belong to the vault: it is both the staker and the
 * withdrawer. An account can still be locked, see `canVaultWithdraw`. The RPC
 * applies both filters, so accounts that others create with the vault as the
 * staker cannot slow this down. Throws when a read fails.
 */
export async function getStakeAccountsForVault(
  connection: Connection,
  vaultAddress: PublicKey
): Promise<StakeAccountInfo[]> {
  const bytes = vaultAddress.toBase58();
  const [accounts, { value: clockAccounts }] = await Promise.all([
    connection.getParsedProgramAccounts(StakeProgram.programId, {
      filters: [
        { memcmp: { offset: STAKER_OFFSET, bytes } },
        { memcmp: { offset: WITHDRAWER_OFFSET, bytes } },
      ],
    }),
    connection.getMultipleParsedAccounts(STAKE_CLOCK_KEYS),
  ]);
  const clock = parseStakeClock(clockAccounts);

  // web3.js returns each account's `lamports` as a JS number, which rounds above
  // 2^53 (any stake over ~9M native tokens). A close withdraws the EXACT balance,
  // so an off-by-a-lamport amount becomes a reverting partial withdraw. Read those
  // balances as strings so `balanceLamports` (and the close amount) stays precise.
  const preciseLamports = await fetchPreciseLamports(
    connection,
    accounts
      .filter(({ account }) => account.lamports > Number.MAX_SAFE_INTEGER)
      .map(({ pubkey }) => pubkey)
  );

  return accounts
    .map(({ pubkey, account }) =>
      toStakeAccountInfo(pubkey, account, clock, preciseLamports.get(pubkey.toBase58()))
    )
    .filter((info): info is StakeAccountInfo => info !== null);
}

/** How many stake-only accounts get a detailed read. Anyone can create more. */
const MAX_STAKE_ONLY_ACCOUNTS = 20;

/**
 * Stake accounts that the vault can delegate and unstake, but that another key
 * can withdraw. Returns the largest ones and the number of all of them. Throws
 * when a read fails.
 */
export async function getStakeOnlyAccounts(
  connection: Connection,
  vaultAddress: PublicKey
): Promise<{ accounts: StakeAccountInfo[]; total: number }> {
  const vault = vaultAddress.toBase58();
  const all = await connection.getProgramAccounts(StakeProgram.programId, {
    dataSlice: { offset: WITHDRAWER_OFFSET, length: 32 },
    filters: [{ memcmp: { offset: STAKER_OFFSET, bytes: vault } }],
  });
  const stakeOnly = all
    .filter(({ account }) => !vaultAddress.toBuffer().equals(account.data))
    .sort((a, b) => b.account.lamports - a.account.lamports);
  if (stakeOnly.length === 0) return { accounts: [], total: 0 };

  const largest = stakeOnly.slice(0, MAX_STAKE_ONLY_ACCOUNTS).map(({ pubkey }) => pubkey);
  const { value } = await connection.getMultipleParsedAccounts([...STAKE_CLOCK_KEYS, ...largest]);
  const clock = parseStakeClock(value);
  const accounts = largest
    .map((pubkey, i) => {
      const account = value[STAKE_CLOCK_KEYS.length + i];
      return account && toStakeAccountInfo(pubkey, account, clock);
    })
    // An account can close or change its authorities between the two reads.
    .filter(
      (info): info is StakeAccountInfo => info?.staker === vault && info.withdrawer !== vault
    );
  return { accounts, total: stakeOnly.length };
}

/**
 * Creates a stake account with a seed, so the vault needs no other signature.
 *
 * This is not `StakeProgram.createAccountWithSeed`, which fails when the address
 * already holds lamports. The address is public while the proposal waits, so
 * anyone could send lamports to it. A transfer and an allocate work either way.
 */
export async function createStakeAccountWithSeedInstructions(
  vaultAddress: PublicKey,
  seed: string,
  lamports: number | bigint
): Promise<{ instructions: TransactionInstruction[]; stakeAccount: PublicKey }> {
  const stakeAccount = await PublicKey.createWithSeed(vaultAddress, seed, StakeProgram.programId);

  const instructions = [
    SystemProgram.transfer({
      fromPubkey: vaultAddress,
      toPubkey: stakeAccount,
      lamports: typeof lamports === 'bigint' ? lamports : BigInt(Math.round(lamports)),
    }),
    // Also makes the stake program the owner.
    SystemProgram.allocate({
      accountPubkey: stakeAccount,
      basePubkey: vaultAddress,
      seed,
      space: StakeProgram.space,
      programId: StakeProgram.programId,
    }),
    StakeProgram.initialize({
      stakePubkey: stakeAccount,
      authorized: new Authorized(vaultAddress, vaultAddress),
      lockup: new Lockup(0, 0, vaultAddress),
    }),
  ];

  return { instructions, stakeAccount };
}

export function createDelegateStakeInstruction(
  stakeAccount: PublicKey,
  vaultAddress: PublicKey,
  validatorVoteAccount: PublicKey
): TransactionInstruction {
  return StakeProgram.delegate({
    stakePubkey: stakeAccount,
    authorizedPubkey: vaultAddress,
    votePubkey: validatorVoteAccount,
  }).instructions[0];
}

export function createDeactivateStakeInstruction(
  stakeAccount: PublicKey,
  vaultAddress: PublicKey
): TransactionInstruction {
  return StakeProgram.deactivate({
    stakePubkey: stakeAccount,
    authorizedPubkey: vaultAddress,
  }).instructions[0];
}

export function createWithdrawStakeInstruction(
  stakeAccount: PublicKey,
  vaultAddress: PublicKey,
  lamports: number | bigint
): TransactionInstruction {
  // If lamports is provided as bigint, we need to manually construct the instruction
  // to preserve precision for very large values (>Number.MAX_SAFE_INTEGER)
  if (typeof lamports === 'bigint') {
    // Manually construct the withdraw instruction with proper u64 serialization
    const type = 4; // Withdraw instruction discriminator
    const data = Buffer.alloc(12);
    data.writeUInt32LE(type, 0);
    // Write lamports as u64 (little-endian)
    data.writeBigUInt64LE(lamports, 4);

    const keys = [
      { pubkey: stakeAccount, isSigner: false, isWritable: true },
      { pubkey: vaultAddress, isSigner: false, isWritable: true },
      {
        pubkey: new PublicKey('SysvarC1ock11111111111111111111111111111111'),
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: new PublicKey('SysvarStakeHistory1111111111111111111111111'),
        isSigner: false,
        isWritable: false,
      },
      { pubkey: vaultAddress, isSigner: true, isWritable: false },
    ];

    return new TransactionInstruction({
      keys,
      programId: StakeProgram.programId,
      data,
    });
  }

  // For regular numbers, use the standard StakeProgram helper
  return StakeProgram.withdraw({
    stakePubkey: stakeAccount,
    authorizedPubkey: vaultAddress,
    toPubkey: vaultAddress,
    lamports,
  }).instructions[0];
}

/** u64::MAX — the "not set" sentinel the stake program uses for activation/deactivation epochs. */
const U64_MAX_STR = '18446744073709551615';

/** Parse a u64 epoch string into a number, treating the u64::MAX sentinel as "unset". */
function parseEpoch(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  const s = String(value);
  if (s === U64_MAX_STR) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Whether a stake account can be fully closed (withdraw the entire balance and
 * deallocate) right now.
 *
 * The on-chain stake program permits a full-balance close iff the account's
 * *effective* stake is exactly 0 — i.e. it is fully cooled down. The withdraw
 * check is `lamports + effective_stake + rent_reserve > balance`, so while any
 * effective stake remains BOTH a full close AND a `balance - reserve` drain fail
 * identically. Our `state === 'inactive'` verdict is exactly `effective_stake == 0`
 * (from `getStakeActivation` / the client-side activation calc), so it is the
 * correct gate. The residual epoch-boundary race (RPC reporting `inactive` an
 * epoch early) is caught by the pre-proposal simulation, which runs the real
 * withdraw against live chain state before anyone signs. The vault must also be
 * the withdrawer, with no lockup in force.
 */
export function isStakeCloseable(account: StakeAccountInfo): boolean {
  return account.state === 'inactive' && canVaultWithdraw(account);
}

/**
 * Lamports to withdraw to CLOSE an inactive stake account — the full balance,
 * which deallocates the account and reclaims the rent-exempt reserve into the
 * vault in a single instruction (no rent left stranded, no second proposal).
 *
 * Uses exact integer lamports (never `float * 1e9`), because the close path is
 * gated on `lamports == balance` exactly: an amount even one lamport short is
 * treated as a partial withdrawal and reverts with `InsufficientFunds` for
 * leaving less than the rent reserve. An inactive account earns no rewards, but
 * anyone can send lamports to it, so this value can become wrong before the
 * proposal executes. Nothing here can prevent that: the approval card compares
 * the amount with the live balance, and a withdrawal that leaves the reserve
 * keeps working.
 *
 * Precondition: `isStakeCloseable(account)` (fully inactive / effective stake 0).
 */
export function getCloseWithdrawLamports(account: StakeAccountInfo): bigint {
  return BigInt(account.balanceLamports);
}

export async function createSplitStakeInstructions(
  sourceStakeAccount: PublicKey,
  vaultAddress: PublicKey,
  lamports: number,
  seed: string,
  connection: Connection
): Promise<{ instructions: TransactionInstruction[]; newStakeAccount: PublicKey }> {
  // Calculate the new stake account address using the seed
  const newStakeAccount = await PublicKey.createWithSeed(
    vaultAddress,
    seed,
    StakeProgram.programId
  );

  // Get rent exempt reserve for the split transaction (optional parameter)
  const rentExemptReserve = await connection.getMinimumBalanceForRentExemption(StakeProgram.space);

  // Create split with seed instruction - this handles both account creation and splitting
  const splitTransaction = StakeProgram.splitWithSeed(
    {
      stakePubkey: sourceStakeAccount,
      authorizedPubkey: vaultAddress,
      splitStakePubkey: newStakeAccount,
      basePubkey: vaultAddress,
      seed,
      lamports,
    },
    rentExemptReserve
  );

  return {
    instructions: splitTransaction.instructions,
    newStakeAccount,
  };
}

export function createMergeStakeInstruction(
  destinationStakeAccount: PublicKey,
  sourceStakeAccount: PublicKey,
  vaultAddress: PublicKey
): TransactionInstruction {
  const mergeTransaction = StakeProgram.merge({
    stakePubkey: destinationStakeAccount,
    sourceStakePubKey: sourceStakeAccount,
    authorizedPubkey: vaultAddress,
  });
  return mergeTransaction.instructions[0];
}

export function getCompatibleMergeAccounts(
  destinationAccount: StakeAccountInfo,
  allAccounts: StakeAccountInfo[]
): StakeAccountInfo[] {
  // Both accounts must have the same authorities and no lockup in force
  if (!canVaultWithdraw(destinationAccount)) return [];

  return allAccounts.filter((sourceAccount) => {
    // Can't merge with itself
    if (sourceAccount.address === destinationAccount.address) {
      return false;
    }

    if (!canVaultWithdraw(sourceAccount)) return false;

    // Must have same validator if both are active/activating
    const bothActiveOrActivating =
      (destinationAccount.state === 'active' || destinationAccount.state === 'activating') &&
      (sourceAccount.state === 'active' || sourceAccount.state === 'activating');

    if (
      bothActiveOrActivating &&
      destinationAccount.delegatedValidator !== sourceAccount.delegatedValidator
    ) {
      return false;
    }

    // Valid merge combinations based on Solana rules:
    const destState = destinationAccount.state;
    const srcState = sourceAccount.state;

    // Two deactivated stakes
    if (destState === 'inactive' && srcState === 'inactive') {
      return true;
    }

    // Inactive stake into activating stake
    if (destState === 'activating' && srcState === 'inactive') {
      return true;
    }

    // Two activated stakes (same validator already checked above)
    if (destState === 'active' && srcState === 'active') {
      return true;
    }

    // Two activating accounts with same activation epoch and same validator
    if (destState === 'activating' && srcState === 'activating') {
      return destinationAccount.activationEpoch === sourceAccount.activationEpoch;
    }

    return false;
  });
}

export async function getMinimumStakeAmount(connection: Connection): Promise<number> {
  const minBalance = await connection.getMinimumBalanceForRentExemption(StakeProgram.space);
  return (minBalance + LAMPORTS_PER_SOL) / LAMPORTS_PER_SOL;
}
