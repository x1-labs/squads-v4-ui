import * as multisig from '@sqds/multisig';
import { PublicKey } from '@solana/web3.js';
import type { Connection } from '@solana/web3.js';
import type { WalletContextState } from '@solana/wallet-adapter-react';
import { signSendAndConfirmV0 } from '~/lib/transaction/signSendAndConfirm';
import type { SendStep } from '~/lib/transaction/signSendAndConfirm';
import type { Execute } from '~/lib/transaction/executes';

export interface ExecuteItem {
  transactionIndex: number;
  execute: Execute;
}

/**
 * Batch execute multiple approved proposals in a single transaction. Get the
 * items from `planBatchExecutes`, which leaves out what must not run in a batch.
 *
 * Sends through the shared pipeline: priority fee, compute budget sized by
 * simulation (a vault execute CPIs into arbitrary programs, so the runtime
 * default is a poor guess either way), fresh blockhash, rebroadcast until expiry.
 */
export async function submitBatchExecutes(
  items: ExecuteItem[],
  connection: Connection,
  multisigPda: string,
  programId: PublicKey,
  wallet: WalletContextState,
  onStep?: (step: SendStep) => void
): Promise<string> {
  if (!wallet.publicKey || !wallet.signTransaction) {
    throw new Error('Wallet must be connected');
  }

  const multisigPubkey = new PublicKey(multisigPda);
  const writableAccounts: PublicKey[] = [multisigPubkey];

  for (const item of items) {
    const index = BigInt(item.transactionIndex);
    writableAccounts.push(
      multisig.getTransactionPda({ multisigPda: multisigPubkey, index, programId })[0],
      multisig.getProposalPda({
        multisigPda: multisigPubkey,
        transactionIndex: index,
        programId,
      })[0]
    );
  }

  // Deduplicate lookup tables by address
  const allLookupTables = items.flatMap((item) => item.execute.lookupTableAccounts);
  const uniqueLookupTables = Array.from(
    new Map(allLookupTables.map((t) => [t.key.toBase58(), t])).values()
  );

  return signSendAndConfirmV0(
    connection,
    wallet,
    items.map((item) => item.execute.instruction),
    {
      lookupTables: uniqueLookupTables,
      writableAccounts,
      label: `BatchExecutes(${items.length})`,
      tooLargeHint: 'Select fewer transactions.',
      onStep,
    }
  );
}
