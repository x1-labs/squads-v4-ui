'use client';
import { PublicKey } from '@solana/web3.js';

/** 32 bytes in base58: 32 to 44 characters, without 0, O, I and l. */
const BASE58_KEY = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * True only when `key` is the exact base58 text of a 32-byte key. Use it on
 * every typed or pasted address: `new PublicKey` alone decodes a look-alike
 * Unicode character to a different key without an error.
 */
export function isPublickey(key: string) {
  if (typeof key !== 'string' || !BASE58_KEY.test(key)) return false;
  try {
    return new PublicKey(key).toBase58() === key;
  } catch {
    return false;
  }
}
