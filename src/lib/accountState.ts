/**
 * Telling a missing account apart from a read that failed. A summary may say
 * "does not exist" only for the first, and must never treat either as a match.
 */
import type { AccountInfo, Connection, PublicKey } from '@solana/web3.js';
import { SystemProgram } from '@solana/web3.js';

/** A read that tells a missing account (`value: null`) apart from a failed one. */
export type ReadResult<T> = { ok: true; value: T | null } | { ok: false };

/** A settled read: `undefined` when it failed, `null` when the account does not exist. */
export type Read<T> = T | null | undefined;

/**
 * Whether an account counts as existing. Anyone can send lamports to an unused
 * address; the System Program still owns it, and `init` accepts it.
 */
export function isInitializedAccount(
  info: Pick<AccountInfo<Buffer>, 'owner' | 'data'> | null
): boolean {
  if (!info) return false;
  return !info.owner.equals(SystemProgram.programId) || info.data.length > 0;
}

/**
 * The cached account fetcher answers `null` for missing, undecodable and
 * unreachable accounts alike. Look again to find out which one it was.
 */
export async function explainNull<T>(
  value: T | null,
  connection: Connection,
  address: PublicKey
): Promise<ReadResult<T>> {
  if (value !== null) return { ok: true, value };
  try {
    const info = await connection.getAccountInfo(address);
    return isInitializedAccount(info) ? { ok: false } : { ok: true, value: null };
  } catch {
    return { ok: false };
  }
}
