import type { DecodedInstruction } from '../transaction/simpleDecoder';
import { accountByName } from '../instructions/args';
import { toBigInt } from '../utils/anchorValues';
import { type PreflightResult, emptyPreflight } from '../preflight';

/**
 * SPL Token / Token-2022 `MintTo` and `MintToChecked`: the mint authority
 * creates `amount` new base units of `mint` in the `token` account. Both
 * instructions take [mint, token, mintAuthority, ...multisig signers]; the
 * checked form adds the mint's decimals, which the program verifies.
 */
export interface MintToInstruction {
  mint?: string;
  destination?: string;
  authority?: string;
  amount: bigint | null;
  /** Present only on `MintToChecked`. */
  decimals: number | null;
}

export function readMintTo(instruction: DecodedInstruction): MintToInstruction {
  const args = instruction.args ?? {};
  const decimals = toBigInt(args.decimals);
  return {
    // Kinobi IDL names first; the positions cover the hardcoded decoder path.
    mint: accountByName(instruction, 'mint', 0),
    destination: accountByName(instruction, 'token', 1),
    authority: accountByName(instruction, 'mintAuthority', 2),
    amount: toBigInt(args.amount),
    decimals: decimals === null ? null : Number(decimals),
  };
}

const MINT_INSTRUCTIONS = new Set(['mintto', 'minttochecked']);

/**
 * Base units minted of `mint` by earlier instructions in the same proposal, so
 * a second mint of one token shows the supply the first one leaves behind.
 */
export function priorMintedAmount(
  mint: string | undefined,
  priorInstructions: DecodedInstruction[] | undefined
): bigint {
  let total = BigInt(0);
  if (!mint) return total;
  for (const prior of priorInstructions ?? []) {
    const name = prior.instructionName?.replace(/[^a-zA-Z]/g, '').toLowerCase();
    if (!MINT_INSTRUCTIONS.has(name)) continue;
    const earlier = readMintTo(prior);
    if (earlier.mint === mint && earlier.amount !== null) total += earlier.amount;
  }
  return total;
}

/** The mint as the chain holds it now. */
export interface MintState {
  /** Token program that owns the mint account. */
  owner: string;
  decimals: number;
  supply: bigint;
  /** `null` when minting is disabled for good (fixed supply). */
  mintAuthority: string | null;
}

/** The destination token account as the chain holds it now. */
export interface DestinationState {
  mint: string;
  /** Wallet that owns the token account. */
  owner: string;
  frozen: boolean;
}

const U64_MAX = (BigInt(1) << BigInt(64)) - BigInt(1);

/**
 * Guards the token program applies in `process_mint_to`, in the order it
 * applies them. `undefined` state means the account could not be read; `null`
 * means it does not exist (or is not a mint). `destinationCreatedEarlier` is set
 * when an earlier instruction in the same proposal creates the destination.
 */
export function mintToPreflight(
  programId: string,
  ix: MintToInstruction,
  mint: MintState | null | undefined,
  destination: DestinationState | 'not-a-token-account' | null | undefined,
  destinationCreatedEarlier = false
): PreflightResult {
  const result = emptyPreflight();

  if (mint === undefined || destination === undefined) {
    result.unverified.push('Could not read the mint or destination account');
    return result;
  }
  if (mint === null) {
    result.rejections.push({
      error: 'InvalidAccountData',
      reason: 'The mint account does not exist or is not a token mint',
    });
    return result;
  }
  if (mint.owner !== programId) {
    result.rejections.push({
      error: 'IncorrectProgramId',
      reason: `The mint is owned by ${mint.owner}, not the token program this instruction calls`,
    });
  }
  if (destination === null) {
    if (!destinationCreatedEarlier) {
      result.rejections.push({
        error: 'UninitializedState',
        code: 9,
        reason: 'The destination token account does not exist yet',
      });
    }
  } else if (destination === 'not-a-token-account') {
    result.rejections.push({
      error: 'InvalidAccountData',
      reason: 'The destination is not a token account',
    });
  } else {
    if (destination.frozen) {
      result.rejections.push({
        error: 'AccountFrozen',
        code: 17,
        reason: 'The destination token account is frozen',
      });
    }
    if (destination.mint !== ix.mint) {
      result.rejections.push({
        error: 'MintMismatch',
        code: 3,
        reason: 'The destination token account holds a different token',
      });
    }
  }
  if (ix.decimals !== null && ix.decimals !== mint.decimals) {
    result.rejections.push({
      error: 'MintDecimalsMismatch',
      code: 18,
      reason: `The instruction says ${ix.decimals} decimals; the mint has ${mint.decimals}`,
    });
  }
  if (mint.mintAuthority === null) {
    result.rejections.push({
      error: 'FixedSupply',
      code: 5,
      reason: 'Minting is disabled for this token: it has no mint authority',
    });
  } else if (ix.authority && mint.mintAuthority !== ix.authority) {
    result.rejections.push({
      error: 'OwnerMismatch',
      code: 4,
      reason: `The signing authority is not the mint authority (${mint.mintAuthority})`,
    });
  }
  if (ix.amount !== null && mint.supply + ix.amount > U64_MAX) {
    result.rejections.push({
      error: 'Overflow',
      code: 14,
      reason: 'Total supply would exceed the u64 maximum',
    });
  }
  return result;
}

/**
 * How much the mint grows supply, as a percentage with enough precision to be
 * non-zero for small mints. `null` when there is no existing supply.
 */
export function supplyIncreasePercent(supply: bigint, amount: bigint): string | null {
  if (supply <= BigInt(0)) return null;
  // Percent scaled by 1e6, so bigint division keeps six decimal places.
  const scaled = (amount * BigInt(100_000_000)) / supply;
  const percent = Number(scaled) / 1_000_000;
  if (percent === 0) return '<0.000001%';
  const digits = percent >= 1 ? 2 : percent >= 0.01 ? 4 : 6;
  return `${percent.toFixed(digits)}%`;
}
