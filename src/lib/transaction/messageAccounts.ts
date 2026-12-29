import { AddressLookupTableAccount, AddressLookupTableProgram, PublicKey } from '@solana/web3.js';
import type { AccountInfo, Connection } from '@solana/web3.js';

/**
 * The parts of a stored message that decoding needs. Both the SDK's
 * `VaultTransactionMessage` and the output of its `transactionMessageBeet` fit.
 */
export interface VaultMessage {
  numSigners: number;
  numWritableSigners: number;
  numWritableNonSigners: number;
  accountKeys: PublicKey[];
  instructions: Array<{
    programIdIndex: number;
    accountIndexes: Uint8Array | number[];
    data: Uint8Array | number[];
  }>;
  addressTableLookups: Array<{
    accountKey: PublicKey;
    writableIndexes: Uint8Array | number[];
    readonlyIndexes: Uint8Array | number[];
  }>;
}

/** Addresses of one lookup table, or why they could not be read. */
export type LookupTable = { addresses: PublicKey[] } | { error: string };

export interface MessageAccount {
  pubkey: PublicKey;
  isSigner: boolean;
  isWritable: boolean;
  /** Set when the address could not be read: the reason, as a sentence for the approver. */
  unresolved?: string;
}

/** `getMultipleAccountsInfo` takes at most this many addresses. */
export const ACCOUNTS_PER_REQUEST = 100;

/**
 * Stands in for an address that could not be read. It prints as text that says
 * so, equals no address, and refuses to give bytes, so that no code can take it
 * for a real account.
 */
export class UnresolvedAddress extends PublicKey {
  private readonly label: string;

  constructor(label: string) {
    super(new Uint8Array(32).fill(0xff));
    this.label = label;
  }

  equals(): boolean {
    return false;
  }

  toBase58(): string {
    return this.label;
  }

  toJSON(): string {
    return this.label;
  }

  toString(): string {
    return this.label;
  }

  toBytes(): Uint8Array {
    throw new Error(this.label);
  }

  toBuffer(): Buffer {
    throw new Error(this.label);
  }
}

function unresolvedAccount(label: string, reason: string, isWritable: boolean): MessageAccount {
  return {
    pubkey: new UnresolvedAddress(label),
    isSigner: false,
    isWritable,
    unresolved: reason,
  };
}

/** Writable flag of a key in the message itself, as the program computes it. */
function isStaticWritable(message: VaultMessage, index: number): boolean {
  if (index < message.numSigners) return index < message.numWritableSigners;
  return index - message.numSigners < message.numWritableNonSigners;
}

/**
 * All accounts of a message in the order that instruction indexes use: the keys
 * in the message, then the writable entries of every lookup table, then the
 * read-only entries of every lookup table.
 */
export function resolveMessageAccounts(
  message: VaultMessage,
  tables: Map<string, LookupTable>
): MessageAccount[] {
  const loadFrom = (
    lookup: VaultMessage['addressTableLookups'][number],
    entries: Uint8Array | number[],
    isWritable: boolean
  ): MessageAccount[] => {
    const table = lookup.accountKey.toBase58();
    const loaded = tables.get(table) ?? { error: `Lookup table ${table} was not loaded.` };
    return Array.from(entries, (entry) => {
      const label = `Unresolved (entry ${entry} of lookup table ${table})`;
      if ('error' in loaded) return unresolvedAccount(label, loaded.error, isWritable);
      const pubkey = loaded.addresses[entry];
      if (pubkey) return { pubkey, isSigner: false, isWritable };
      return unresolvedAccount(
        label,
        `Lookup table ${table} has no entry ${entry} yet. Its owner can still add any address there, even after approval.`,
        isWritable
      );
    });
  };

  return [
    ...message.accountKeys.map((key, index) => ({
      // The SDK makes its keys with its own copy of web3.js
      pubkey: new PublicKey(key),
      isSigner: index < message.numSigners,
      isWritable: isStaticWritable(message, index),
    })),
    ...message.addressTableLookups.flatMap((l) => loadFrom(l, l.writableIndexes, true)),
    ...message.addressTableLookups.flatMap((l) => loadFrom(l, l.readonlyIndexes, false)),
  ];
}

/** The account at an instruction's index. An index past the end is unresolved too. */
export function accountAt(accounts: MessageAccount[], index: number): MessageAccount {
  return (
    accounts[index] ??
    unresolvedAccount(
      `Unresolved (account index ${index})`,
      `The message has no account with index ${index}.`,
      false
    )
  );
}

function parseLookupTable(address: string, info: AccountInfo<Buffer> | null): LookupTable {
  if (!info) return { error: `Lookup table ${address} does not exist.` };
  if (!info.owner.equals(AddressLookupTableProgram.programId)) {
    return { error: `${address} is not a lookup table.` };
  }
  try {
    return { addresses: AddressLookupTableAccount.deserialize(info.data).addresses };
  } catch {
    return { error: `Lookup table ${address} could not be read.` };
  }
}

/**
 * Loads accounts in chunks, in the order given. `undefined` marks an account
 * whose request failed, which is not the same as `null`: it does not exist.
 */
export async function loadAccountsInChunks(
  connection: Connection,
  addresses: PublicKey[]
): Promise<Array<AccountInfo<Buffer> | null | undefined>> {
  const chunks: PublicKey[][] = [];
  for (let i = 0; i < addresses.length; i += ACCOUNTS_PER_REQUEST) {
    chunks.push(addresses.slice(i, i + ACCOUNTS_PER_REQUEST));
  }
  const loaded = await Promise.all(
    chunks.map(async (chunk): Promise<Array<AccountInfo<Buffer> | null | undefined>> => {
      try {
        return await connection.getMultipleAccountsInfo(chunk);
      } catch (error) {
        console.warn('Failed to load accounts:', error);
        return chunk.map(() => undefined);
      }
    })
  );
  return loaded.flat();
}

/**
 * Loads every lookup table that the messages use, once each. Never throws: a
 * table that cannot be read has an error, and its addresses stay unresolved.
 */
export async function loadLookupTables(
  connection: Connection,
  messages: VaultMessage[]
): Promise<Map<string, LookupTable>> {
  const keys = new Map<string, PublicKey>();
  for (const message of messages) {
    for (const { accountKey } of message.addressTableLookups) {
      keys.set(accountKey.toBase58(), accountKey);
    }
  }

  const infos = await loadAccountsInChunks(connection, [...keys.values()]);
  return new Map(
    [...keys.keys()].map((address, i) => {
      const info = infos[i];
      return [
        address,
        info === undefined
          ? { error: `Lookup table ${address} could not be loaded from the network.` }
          : parseLookupTable(address, info),
      ];
    })
  );
}
