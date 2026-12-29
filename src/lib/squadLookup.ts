import type { Connection, PublicKey } from '@solana/web3.js';
import type * as multisig from '@sqds/multisig';
import { parseMultisig } from './squadsAccounts';

export type SquadLookup =
  | { status: 'found'; account: multisig.generated.Multisig }
  | { status: 'missing' }
  | { status: 'not-a-squad'; reason: string };

/** Rejects only when the RPC read fails, which says nothing about the address. */
export async function lookUpSquad(
  connection: Connection,
  address: PublicKey,
  programId: PublicKey
): Promise<SquadLookup> {
  const info = await connection.getAccountInfo(address);
  if (!info) return { status: 'missing' };
  try {
    return { status: 'found', account: parseMultisig(info, programId) };
  } catch (error) {
    return { status: 'not-a-squad', reason: (error as Error).message };
  }
}
