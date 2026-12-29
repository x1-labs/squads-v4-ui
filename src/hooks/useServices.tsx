import * as multisig from '@sqds/multisig';
import { queryOptions, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Connection, PublicKey } from '@solana/web3.js';
import { useMultisigData } from './useMultisigData';
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { getDecoderInstance } from '@/lib/transaction/decoderInstance';
import { extractTransactionTags } from '@/lib/instructions/extractor';
import { TransactionTag } from '@/lib/instructions/types';
import { lookUpSquad, type SquadLookup } from '@/lib/squadLookup';
import { loadSquadsTransaction } from '@/lib/squadsAccounts';

// The program and the RPC decide what an address holds, so they are in the key.
const useSquadQueryOptions = () => {
  const { connection, rpcUrl, programId, multisigAddress } = useMultisigData();

  return queryOptions({
    queryKey: ['multisig', multisigAddress, programId.toBase58(), rpcUrl],
    queryFn: async () =>
      multisigAddress
        ? lookUpSquad(connection, new PublicKey(multisigAddress), programId)
        : null,
  });
};

const toMultisig = (lookup: SquadLookup | null) =>
  lookup?.status === 'found' ? lookup.account : null;

/**
 * The squad on screen, or null when no squad is chosen or its address holds no
 * squad. Throws to the error boundary when the RPC read fails.
 */
export const useMultisig = () =>
  useSuspenseQuery({ ...useSquadQueryOptions(), select: toMultisig });

/**
 * The same read without suspending or throwing, for components that must tell
 * a failed read from an address that is not a squad.
 */
export const useSquadLookup = () => useQuery(useSquadQueryOptions());

export const useBalance = () => {
  const { connection, multisigVault } = useMultisigData();

  return useSuspenseQuery({
    queryKey: ['balance', multisigVault?.toBase58()],
    queryFn: async () => {
      if (!multisigVault) return null;
      try {
        return connection.getBalance(multisigVault);
      } catch (error) {
        console.error(error);
        return null;
      }
    },
  });
};

export const useGetTokens = () => {
  const { connection, multisigVault } = useMultisigData();

  return useSuspenseQuery({
    queryKey: ['tokenBalances', multisigVault?.toBase58()],
    queryFn: async () => {
      if (!multisigVault) return null;
      try {
        const classicTokens = await connection.getParsedTokenAccountsByOwner(multisigVault, {
          programId: TOKEN_PROGRAM_ID,
        });
        const t22Tokens = await connection.getParsedTokenAccountsByOwner(multisigVault, {
          programId: TOKEN_2022_PROGRAM_ID,
        });
        return classicTokens.value.concat(t22Tokens.value);
      } catch (error) {
        console.error(error);
        return null;
      }
    },
  });
};

// Optimized version - doesn't extract tags, uses parallel fetching
async function fetchTransactionDataFast(
  connection: Connection,
  multisigPda: PublicKey,
  index: bigint,
  programId: PublicKey
) {
  const transactionPda = multisig.getTransactionPda({
    multisigPda,
    index,
    programId,
  });
  const proposalPda = multisig.getProposalPda({
    multisigPda,
    transactionIndex: index,
    programId,
  });

  // Fetch proposal and transaction type in parallel
  const [proposal, transactionType] = await Promise.all([
    // Fetch proposal
    multisig.accounts.Proposal.fromAccountAddress(connection as any, proposalPda[0]).catch(
      () => null
    ),

    // Determine transaction type
    loadSquadsTransaction(connection, transactionPda[0], programId)
      .then((tx) => (tx?.kind === 'vault' || tx?.kind === 'config' ? tx.kind : 'unknown'))
      .catch(() => 'unknown' as const),
  ]);

  // Extract tags efficiently - only decode if vault transaction
  let tags: TransactionTag[] = [];
  if (transactionType === 'vault' || transactionType === 'config') {
    try {
      const decoder = getDecoderInstance(connection);
      const decoded = await decoder.decodeVaultTransaction(multisigPda, index, programId);
      if (!decoded.error && decoded.instructions.length > 0) {
        const extractedTags = extractTransactionTags(decoded);
        tags = extractedTags.tags;
      }
    } catch (error) {
      console.debug('Failed to extract tags for transaction', index, error);
    }
  }

  return { transactionPda, proposal, index, transactionType, tags };
}

export const useTransactions = (startIndex: number, endIndex: number) => {
  const { connection, programId, multisigAddress } = useMultisigData();

  return useSuspenseQuery({
    queryKey: [
      'transactions',
      { startIndex, endIndex, multisigAddress, programId: programId.toBase58() },
    ],
    queryFn: async () => {
      if (!multisigAddress) return null;
      try {
        const multisigPda = new PublicKey(multisigAddress);
        // Create all fetch promises in parallel
        const promises: Promise<any>[] = [];
        for (let i = 0; i <= startIndex - endIndex; i++) {
          const index = BigInt(startIndex - i);
          promises.push(fetchTransactionDataFast(connection, multisigPda, index, programId));
        }

        // Wait for all to complete
        const results = await Promise.all(promises);
        return results;
      } catch (error) {
        return null;
      }
    },
  });
};
