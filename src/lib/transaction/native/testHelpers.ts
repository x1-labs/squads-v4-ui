import { Keypair } from '@solana/web3.js';
import type { TransactionInstruction } from '@solana/web3.js';
import { decodeNative } from './decode';
import type { NativeProgram } from './decode';

/** A new random address. */
export const key = () => Keypair.generate().publicKey;

export const decodeIx = (
  program: NativeProgram,
  ix: Pick<TransactionInstruction, 'data' | 'keys'>
) => decodeNative(program, ix.data, ix.keys);

export const meta = (pubkey: ReturnType<typeof key>, isSigner = false) => ({
  pubkey,
  isSigner,
  isWritable: false,
});

export const u32 = (value: number) => {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value);
  return buffer;
};

export const u64 = (value: bigint) => {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64LE(value);
  return buffer;
};

export const i64 = (value: bigint) => {
  const buffer = Buffer.alloc(8);
  buffer.writeBigInt64LE(value);
  return buffer;
};

/** A string as bincode writes it: u64 length, then the bytes. */
export const seedBytes = (seed: string) =>
  Buffer.concat([u64(BigInt(seed.length)), Buffer.from(seed)]);
