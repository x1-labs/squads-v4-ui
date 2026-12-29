/**
 * What the bridge's token and vault instructions change, compared with the
 * chain. Each result has an `unknown` case, so a value that is loading, missing
 * or unreadable never reads as a match.
 */
import type { AccountInfo } from '@solana/web3.js';
import { PublicKey } from '@solana/web3.js';
import type { DecodedInstruction } from '../transaction/simpleDecoder';
import { isInitializedAccount } from '../accountState';
import type { Read } from '../accountState';
import { accountByName } from '../instructions/args';
import { decodeSplMint } from '../spendingLimits';
import { toBigInt } from '../utils/anchorValues';
import { instructionIs } from './preflight';

export type MintInfo =
  | { state: 'found'; decimals: number }
  | { state: 'loading' | 'failed' | 'missing' | 'not-a-mint' };

/** The mint account behind a token being registered. A failed read is the caller's to report. */
export function readMintInfo(mint: PublicKey, info: AccountInfo<Buffer> | null): MintInfo {
  if (!isInitializedAccount(info)) return { state: 'missing' };
  const decoded = decodeSplMint(mint, info);
  return decoded ? { state: 'found', decimals: decoded.decimals } : { state: 'not-a-mint' };
}

const MINT_PROBLEMS = {
  loading: 'Checking the decimals against the mint…',
  failed: 'The mint could not be read, so the decimals are not checked',
  missing: 'No account exists at the mint address, so the decimals are not checked',
  'not-a-mint': 'The account at the mint address is not a token mint',
} as const;

/** `register_token` stores whatever decimals it is given; the program never looks at the mint. */
export function compareMintDecimals(
  claimed: number | null,
  mint: MintInfo
): { status: 'match' | 'mismatch' | 'unknown'; text: string } {
  if (mint.state !== 'found') return { status: 'unknown', text: MINT_PROBLEMS[mint.state] };
  if (claimed === null) {
    return { status: 'unknown', text: 'The decimals in this proposal could not be decoded' };
  }
  return claimed === mint.decimals
    ? { status: 'match', text: 'Same as the mint' }
    : {
        status: 'mismatch',
        text: `The mint has ${mint.decimals} decimals, but this registers ${claimed}. Amounts of this token would be shown wrong`,
      };
}

/** A fee collector that was never set is stored as the all-zero key. */
export function isUnsetKey(address: string): boolean {
  return address === PublicKey.default.toBase58();
}

export function describeCollectorChange(
  next: string | undefined,
  current: Read<string>
): { kind: 'changed' | 'first' | 'cleared' | 'same' | 'unknown'; text: string } {
  if (!next) {
    return { kind: 'unknown', text: 'Sets a fee account that could not be decoded' };
  }
  if (!current) {
    return { kind: 'unknown', text: "Sets the account that receives this token's bridge fees" };
  }
  if (next === current) {
    return { kind: 'same', text: "Keeps the account that receives this token's bridge fees" };
  }
  if (isUnsetKey(next)) {
    return { kind: 'cleared', text: "Removes the account that receives this token's bridge fees" };
  }
  if (isUnsetKey(current)) {
    return { kind: 'first', text: "Sets the first account to receive this token's bridge fees" };
  }
  return { kind: 'changed', text: "Sends this token's bridge fees to a different account" };
}

export interface VaultFacts {
  mint: string | undefined;
  totalLocked: bigint | null;
}

/** The vault as earlier instructions in the same proposal leave it. */
export function vaultBefore(
  vault: Read<VaultFacts>,
  prior: DecodedInstruction[] | undefined,
  programId: string,
  vaultAddress: string | undefined
): Read<VaultFacts> {
  let next = vault;
  for (const ix of prior ?? []) {
    if (!vaultAddress || accountByName(ix, 'vault') !== vaultAddress) continue;
    if (instructionIs(ix, programId, 'initialize_vault')) {
      next = { mint: accountByName(ix, 'token_mint'), totalLocked: BigInt(0) };
    } else if (next && instructionIs(ix, programId, 'set_vault_balance')) {
      next = { ...next, totalLocked: toBigInt(ix.args?.total_locked) };
    }
  }
  return next;
}

/**
 * `total_locked` moves no tokens, but every native payout requires
 * `total_locked >= amount`, so it caps what the bridge can pay out.
 */
export function describeVaultChange(
  before: Read<bigint>,
  next: bigint | null,
  loading: boolean
): { kind: 'lowered' | 'raised' | 'same' | 'unknown'; text: string } {
  const base = "Overwrites the vault's recorded locked total";
  if (next === null) {
    return { kind: 'unknown', text: `${base} with a value that could not be decoded` };
  }
  if (loading) return { kind: 'unknown', text: `${base}. Checking the current total…` };
  if (before === undefined) {
    return { kind: 'unknown', text: `${base}. The current total could not be read` };
  }
  if (before === null) {
    return { kind: 'unknown', text: `${base}, but this vault does not exist on chain now` };
  }
  if (next === before) return { kind: 'same', text: base };
  return next < before
    ? {
        kind: 'lowered',
        text: "Lowers the vault's recorded locked total. No tokens move, but the bridge will not pay out more than the new total",
      }
    : {
        kind: 'raised',
        text: "Raises the vault's recorded locked total. No tokens move, but the bridge may then pay out up to the new total",
      };
}
