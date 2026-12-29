import { PublicKey } from '@solana/web3.js';

/** Reads little-endian instruction data in order. Throws when the data is too short. */
export class ByteReader {
  private offset = 0;
  private data: Buffer;

  constructor(data: Buffer) {
    this.data = data;
  }

  get remaining(): number {
    return this.data.length - this.offset;
  }

  bytes(length: number): Buffer {
    if (length > this.remaining) throw new Error('Instruction data is too short');
    const bytes = this.data.slice(this.offset, this.offset + length);
    this.offset += length;
    return bytes;
  }

  u8(): number {
    return this.bytes(1)[0];
  }

  u16(): number {
    return this.bytes(2).readUInt16LE(0);
  }

  u32(): number {
    return this.bytes(4).readUInt32LE(0);
  }

  u64(): bigint {
    return this.bytes(8).readBigUInt64LE(0);
  }

  i64(): bigint {
    return this.bytes(8).readBigInt64LE(0);
  }

  pubkey(): string {
    return new PublicKey(this.bytes(32)).toBase58();
  }

  /** Bytes with a u64 length in front, as bincode writes a `Vec<u8>`. */
  vec(): Buffer {
    const length = this.u64();
    if (length > BigInt(this.remaining)) throw new Error('Instruction data is too short');
    return this.bytes(Number(length));
  }

  /** A bincode string. Throws when it is not valid UTF-8, as the programs do. */
  string(): string {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(this.vec());
  }

  /** A value after a byte that says if it is there (0 or 1). */
  option<T>(read: () => T): T | null {
    const flag = this.u8();
    if (flag > 1) throw new Error(`Unexpected option byte ${flag}`);
    return flag === 1 ? read() : null;
  }

  /** Skip `length` bytes if they are all that is left and all zero. */
  skipZeroPadding(length: number): void {
    if (this.remaining === length && this.data.slice(this.offset).every((byte) => byte === 0)) {
      this.offset += length;
    }
  }
}
