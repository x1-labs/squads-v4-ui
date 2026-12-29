import { PublicKey } from '@solana/web3.js';
import type { Connection } from '@solana/web3.js';
import * as multisig from '@sqds/multisig';
import { parseSquadsTransaction } from '../squadsAccounts';
import type { SquadsTransaction } from '../squadsAccounts';
import { isAddress } from '../squadPath';

export type TransactionDetails =
  | {
      status: 'found';
      kind: SquadsTransaction['kind'];
      index: bigint;
      proposal: multisig.generated.Proposal | null;
    }
  | { status: 'missing' }
  | { status: 'unreadable'; reason: string }
  /** `squad` is the one that the transaction belongs to. */
  | { status: 'other-squad'; squad: string };

/**
 * Loads the transaction at `address` for the page of the squad `multisigPda`.
 * Both come from the URL, so whoever wrote the link chose them. Only a
 * transaction of this squad is 'found', because the page's buttons sign for
 * this squad. Rejects only when an RPC read fails.
 */
export async function loadTransactionDetails(
  connection: Connection,
  address: string,
  multisigPda: PublicKey,
  programId: PublicKey
): Promise<TransactionDetails> {
  if (!isAddress(address)) {
    return { status: 'unreadable', reason: 'The link does not contain a valid address.' };
  }
  const transactionPda = new PublicKey(address);

  const info = await connection.getAccountInfo(transactionPda);
  if (!info) return { status: 'missing' };

  let transaction: SquadsTransaction;
  try {
    transaction = parseSquadsTransaction(info, programId);
  } catch (error) {
    return { status: 'unreadable', reason: (error as Error).message };
  }

  const { kind, account } = transaction;
  if (!account.multisig.equals(multisigPda)) {
    return { status: 'other-squad', squad: account.multisig.toBase58() };
  }

  const index = BigInt(account.index.toString());
  const [expectedPda] = multisig.getTransactionPda({ multisigPda, index, programId });
  if (!expectedPda.equals(transactionPda)) {
    return {
      status: 'unreadable',
      reason: `This is not the address of transaction #${index} of this squad.`,
    };
  }

  const [proposalPda] = multisig.getProposalPda({
    multisigPda,
    transactionIndex: index,
    programId,
  });
  const proposalInfo = await connection.getAccountInfo(proposalPda);
  // Before the proposal exists, its address can still hold lamports that someone sent there.
  const proposal = proposalInfo?.owner.equals(programId)
    ? multisig.accounts.Proposal.fromAccountInfo(proposalInfo)[0]
    : null;

  return { status: 'found', kind, index, proposal };
}
