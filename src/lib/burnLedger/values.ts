/**
 * Value helpers for burn-ledger instructions (x1-labs/xnt-burn).
 *
 * Kept free of JSON, React and path-alias imports so they can be unit tested.
 */
import { enumVariantName, toBigInt } from '../utils/anchorValues';

/** Same program ID on mainnet and testnet. */
export const BURN_LEDGER_PROGRAM_ID = 'C3JeLNPpdhmg6Ms1dTFF7yuVsNSk3opi7ugavY1wfJPN';

/** Lamports sent here leave the supply at the end of the slot. */
export const INCINERATOR = '1nc1nerator11111111111111111111111111111111';

/** Length of a campaign tag: ASCII, padded with zero bytes. */
export const CAMPAIGN_LEN = 16;

/**
 * Read a campaign tag the way the program checks it: 1 or more printable ASCII
 * bytes, then zero bytes to the end. Returns null when the program would reject it.
 */
export function campaignTag(value: unknown): string | null {
  let bytes: number[];
  try {
    bytes = Array.from(value as ArrayLike<number>);
  } catch {
    return null;
  }
  if (bytes.length !== CAMPAIGN_LEN) return null;
  const zero = bytes.indexOf(0);
  const len = zero === -1 ? CAMPAIGN_LEN : zero;
  if (len === 0) return null;
  const tag = bytes.slice(0, len);
  // Printable ASCII without the space, as Rust's is_ascii_graphic.
  if (!tag.every((b) => b >= 0x21 && b <= 0x7e)) return null;
  if (!bytes.slice(len).every((b) => b === 0)) return null;
  return String.fromCharCode(...tag);
}

export type BurnKindName = 'Liquid' | 'PoolReserve' | 'StakeWithdraw' | 'Other';

const KIND_TEXT: Record<BurnKindName, string> = {
  Liquid: 'Liquid balance of the authority',
  PoolReserve: 'Withdrawn from a stake pool reserve',
  StakeWithdraw: 'Withdrawn from a deactivated stake account',
  Other: 'Other',
};

/** Normalize a decoded `BurnKind` (`{ poolReserve: {} }`) to its name. */
export function burnKind(value: unknown): BurnKindName | null {
  const name = enumVariantName(value);
  return name && name in KIND_TEXT ? (name as BurnKindName) : null;
}

/** One-line description of where the burned lamports came from. */
export function describeBurnKind(kind: BurnKindName | null): string {
  return kind ? KIND_TEXT[kind] : 'Unknown kind';
}

/**
 * The xnt-burn CLI numbers each burn (Squads transaction index << 8) | position.
 * Other callers can pick any id, so this is only a reading aid.
 */
export function splitRecordId(value: unknown): { txIndex: bigint; position: number } | null {
  const id = toBigInt(value);
  if (id === null || id < BigInt(0)) return null;
  return { txIndex: id >> BigInt(8), position: Number(id & BigInt(0xff)) };
}
