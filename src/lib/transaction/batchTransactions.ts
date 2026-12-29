import * as multisig from '@sqds/multisig';
import type { AccountInfo, Connection, PublicKey } from '@solana/web3.js';
import { loadAccountsInChunks } from './messageAccounts';
import type { VaultMessage } from './messageAccounts';

/** A batch can hold any number of transactions, so only this many are loaded. */
export const MAX_BATCH_TRANSACTIONS = 200;

/** One transaction of a batch, by its number in the batch. The first is 1. */
export type BatchTransaction =
  | { number: number; message: VaultMessage }
  | { number: number; error: string };

function parseBatchTransaction(
  number: number,
  info: AccountInfo<Buffer> | null | undefined,
  programId: PublicKey
): BatchTransaction {
  if (info === undefined) {
    return { number, error: `Transaction ${number} could not be loaded from the network.` };
  }
  if (info === null) {
    return { number, error: `Transaction ${number} does not exist on chain.` };
  }
  const discriminator = multisig.generated.vaultBatchTransactionDiscriminator;
  if (!info.owner.equals(programId) || !discriminator.every((byte, i) => info.data[i] === byte)) {
    return { number, error: `Transaction ${number} is not a Squads batch transaction.` };
  }
  try {
    const [account] = multisig.accounts.VaultBatchTransaction.fromAccountInfo(info);
    return { number, message: account.message };
  } catch {
    return { number, error: `Transaction ${number} could not be read.` };
  }
}

/**
 * Loads the transactions of a batch, at most `MAX_BATCH_TRANSACTIONS`. Never
 * throws: a transaction that could not be loaded has an error in its place.
 */
export async function loadBatchTransactions(
  connection: Connection,
  batch: { multisigPda: PublicKey; index: bigint; size: number },
  programId: PublicKey
): Promise<BatchTransaction[]> {
  const count = Math.min(batch.size, MAX_BATCH_TRANSACTIONS);
  const numbers = Array.from({ length: count }, (_, i) => i + 1);
  const addresses = numbers.map(
    (number) =>
      multisig.getBatchTransactionPda({
        multisigPda: batch.multisigPda,
        batchIndex: batch.index,
        transactionIndex: number,
        programId,
      })[0]
  );
  const infos = await loadAccountsInChunks(connection, addresses);
  return numbers.map((number, i) => parseBatchTransaction(number, infos[i], programId));
}
