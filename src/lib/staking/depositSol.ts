import {
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  type AccountInfo,
} from '@solana/web3.js';
import { unpackAccount } from '@solana/spl-token';
import { StakePoolInstruction, type DepositSolParams } from '@x1-labs/spl-stake-pool';

export interface DepositSolPoolState {
  totalLamports: bigint;
  poolTokenSupply: bigint;
  solDepositFee: { numerator: bigint; denominator: bigint };
}

/**
 * Pool tokens a deposit of `lamports` mints to the depositor and to the pool as
 * its fee. Mirrors the program: the exchange rate rounds down, the fee rounds up.
 */
export function quoteDepositSol(
  pool: DepositSolPoolState,
  lamports: bigint
): { poolTokens: bigint; feePoolTokens: bigint } {
  const minted =
    pool.totalLamports === 0n || pool.poolTokenSupply === 0n
      ? lamports
      : (lamports * pool.poolTokenSupply) / pool.totalLamports;
  const { numerator, denominator } = pool.solDepositFee;
  const feePoolTokens =
    denominator === 0n ? 0n : (minted * numerator + denominator - 1n) / denominator;
  return { poolTokens: minted - feePoolTokens, feePoolTokens };
}

/**
 * How far the payout may fall below the quote before the deposit fails, in basis
 * points. Rewards make a pool token dearer every epoch (about 0.014% on X1), so
 * a proposal needs room to wait for votes. The pool's manager can raise the
 * deposit fee at any time, up to 100%, and this is all a raise can take.
 */
const DEPOSIT_TOLERANCE_BPS = 50n;

/** Fewest pool tokens the deposit may mint to the vault, rounded up. */
export function minimumPoolTokensOut(expected: bigint): bigint {
  return (expected * (10_000n - DEPOSIT_TOLERANCE_BPS) + 9_999n) / 10_000n;
}

const DEPOSIT_SOL_WITH_SLIPPAGE = 25;

/**
 * The stake pool's DepositSolWithSlippage, which the library has no builder for.
 * It takes DepositSol's accounts, and fails when the pool would mint fewer than
 * `minimumPoolTokensOut` tokens to the destination.
 */
export function createDepositSolInstruction(
  params: Omit<DepositSolParams, 'lamports'> & { lamports: bigint; minimumPoolTokensOut: bigint }
): TransactionInstruction {
  const { lamports, minimumPoolTokensOut: minimum, ...rest } = params;
  const ix = StakePoolInstruction.depositSol({ ...rest, lamports: 0 });
  const data = Buffer.alloc(17);
  data.writeUInt8(DEPOSIT_SOL_WITH_SLIPPAGE, 0);
  data.writeBigUInt64LE(lamports, 1);
  data.writeBigUInt64LE(minimum, 9);
  ix.data = data;
  return ix;
}

/**
 * Why the vault's associated pool token account can't receive a deposit, or null
 * if it can. An account that does not exist yet is fine: the proposal creates it.
 */
export function poolTokenAccountProblem(
  info: AccountInfo<Buffer> | null,
  expected: { address: PublicKey; mint: PublicKey; vault: PublicKey; tokenProgramId: PublicKey }
): string | null {
  const { address, mint, vault, tokenProgramId } = expected;
  // Anyone can send lamports to the address before the account is created.
  if (!info || (info.owner.equals(SystemProgram.programId) && info.data.length === 0)) return null;

  let account;
  try {
    account = unpackAccount(address, info, tokenProgramId);
  } catch {
    return `${address.toBase58()} is not a valid token account`;
  }
  if (!account.mint.equals(mint)) {
    return `The vault's pool token account ${address.toBase58()} holds a different token`;
  }
  if (!account.owner.equals(vault)) {
    return `The vault's pool token account ${address.toBase58()} now belongs to ${account.owner.toBase58()}`;
  }
  return null;
}

/** Turn a simulated deposit revert into a message the proposer can act on. */
export function describeDepositSolSimulationError(result: {
  error: string;
  logs?: string[];
}): string {
  // Matched on the pool's own log lines: the token program reuses its error numbers.
  const haystack = `${result.error} ${(result.logs || []).join(' ')}`.toLowerCase();
  if (haystack.includes('insufficientfundsforfee') || haystack.includes('funds for fee')) {
    return 'Simulation failed: the connected wallet does not have enough to cover the transaction fee. Fund the wallet and try again.';
  }
  if (haystack.includes('exceeds desired slippage limit')) {
    return 'Simulation failed: the pool now gives fewer pool tokens than the minimum shown. Check the new quote and try again.';
  }
  if (haystack.includes('first update old validator stake account balances')) {
    return 'Simulation failed: the pool has not been updated for the new epoch yet. Try again later.';
  }
  if (haystack.includes('insufficient lamports') || haystack.includes('insufficientfundsforrent')) {
    return 'Simulation failed: the vault does not have enough for this deposit. It also pays the rent of its pool token account on a first deposit. Lower the amount.';
  }
  return `Simulation failed before signing: ${result.error}. Nothing was submitted.`;
}
