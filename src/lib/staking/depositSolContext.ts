import { Connection, PublicKey } from '@solana/web3.js';
import { getAssociatedTokenAddressSync, unpackMint } from '@solana/spl-token';
import { getStakePoolAccount } from '@x1-labs/spl-stake-pool';
import { poolTokenAccountProblem, type DepositSolPoolState } from './depositSol';

export interface DepositSolContext {
  pool: DepositSolPoolState;
  poolMint: PublicKey;
  reserveStake: PublicKey;
  managerFeeAccount: PublicKey;
  tokenProgramId: PublicKey;
  decimals: number;
  /** The vault's associated pool token account, whether or not it exists yet. */
  destinationPoolAccount: PublicKey;
  /** Why that account can't receive the pool tokens, or null if it can. */
  destinationProblem: string | null;
}

const toBigInt = (value: { toString(): string }) => BigInt(value.toString());

/** Live pool state and the token account a DepositSol from `vault` mints to. */
export async function fetchDepositSolContext(
  connection: Connection,
  stakePoolAddress: PublicKey,
  vault: PublicKey
): Promise<DepositSolContext> {
  const stakePool = (await getStakePoolAccount(connection as any, stakePoolAddress)).account.data;
  const { poolMint, tokenProgramId } = stakePool;
  const destinationPoolAccount = getAssociatedTokenAddressSync(
    poolMint,
    vault,
    true,
    tokenProgramId
  );

  const [mintInfo, destinationInfo] = await connection.getMultipleAccountsInfo([
    poolMint,
    destinationPoolAccount,
  ]);
  // The address above is only right for the token program that owns the mint.
  if (!mintInfo?.owner.equals(tokenProgramId)) {
    throw new Error("Could not read the pool's token mint");
  }

  return {
    pool: {
      totalLamports: toBigInt(stakePool.totalLamports),
      poolTokenSupply: toBigInt(stakePool.poolTokenSupply),
      solDepositFee: {
        numerator: toBigInt(stakePool.solDepositFee.numerator),
        denominator: toBigInt(stakePool.solDepositFee.denominator),
      },
    },
    poolMint,
    reserveStake: stakePool.reserveStake,
    managerFeeAccount: stakePool.managerFeeAccount,
    tokenProgramId,
    decimals: unpackMint(poolMint, mintInfo, tokenProgramId).decimals,
    destinationPoolAccount,
    destinationProblem: poolTokenAccountProblem(destinationInfo, {
      address: destinationPoolAccount,
      mint: poolMint,
      vault,
      tokenProgramId,
    }),
  };
}
