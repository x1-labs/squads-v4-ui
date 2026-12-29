import * as multisig from '@sqds/multisig';
import type { AccountInfo, Connection, PublicKey } from '@solana/web3.js';

/**
 * Reads Squads accounts after checking what they are.
 *
 * The SDK's `fromAccountAddress` deserializes whatever bytes it finds: it looks
 * at neither the account's owner nor its discriminator. So a config transaction
 * can parse as a vault transaction, and an account that another program wrote
 * can parse as a squad. The owner check is also what makes the lengths inside
 * the data safe to loop over, since only the Squads program writes them.
 */
export type SquadsTransaction =
  | { kind: 'vault'; account: multisig.generated.VaultTransaction }
  | { kind: 'config'; account: multisig.generated.ConfigTransaction }
  | { kind: 'batch'; account: multisig.generated.Batch };

function hasDiscriminator(data: Buffer, discriminator: number[]): boolean {
  return data.length >= 8 && discriminator.every((byte, i) => data[i] === byte);
}

function assertOwner(info: AccountInfo<Buffer>, programId: PublicKey) {
  if (!info.owner.equals(programId)) {
    throw new Error('This account is not owned by the Squads program.');
  }
}

export function parseMultisig(
  info: AccountInfo<Buffer>,
  programId: PublicKey
): multisig.generated.Multisig {
  assertOwner(info, programId);
  if (!hasDiscriminator(info.data, multisig.generated.multisigDiscriminator)) {
    throw new Error('This account is not a squad.');
  }
  return multisig.accounts.Multisig.fromAccountInfo(info)[0];
}

export function parseSquadsTransaction(
  info: AccountInfo<Buffer>,
  programId: PublicKey
): SquadsTransaction {
  assertOwner(info, programId);
  const { generated, accounts } = multisig;
  if (hasDiscriminator(info.data, generated.vaultTransactionDiscriminator)) {
    return { kind: 'vault', account: accounts.VaultTransaction.fromAccountInfo(info)[0] };
  }
  if (hasDiscriminator(info.data, generated.configTransactionDiscriminator)) {
    return { kind: 'config', account: accounts.ConfigTransaction.fromAccountInfo(info)[0] };
  }
  if (hasDiscriminator(info.data, generated.batchDiscriminator)) {
    return { kind: 'batch', account: accounts.Batch.fromAccountInfo(info)[0] };
  }
  throw new Error('This account is not a Squads transaction.');
}

/** Null when the account does not exist; throws when it is not a squad. */
export async function loadMultisig(
  connection: Connection,
  address: PublicKey,
  programId: PublicKey
): Promise<multisig.generated.Multisig | null> {
  const info = await connection.getAccountInfo(address);
  return info ? parseMultisig(info, programId) : null;
}

/** Null when the account does not exist; throws when it is not a Squads transaction. */
export async function loadSquadsTransaction(
  connection: Connection,
  address: PublicKey,
  programId: PublicKey
): Promise<SquadsTransaction | null> {
  const info = await connection.getAccountInfo(address);
  return info ? parseSquadsTransaction(info, programId) : null;
}
