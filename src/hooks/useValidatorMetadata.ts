import { useQueries, useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { Connection } from '@solana/web3.js';
import { getValidatorMetadata, ValidatorMetadata } from '@/lib/staking/validatorMetadata';
import { useMultisigData } from './useMultisigData';
import { useLoadRemoteImages } from './useSettings';

const validatorQuery = (voteAccount: string, connection: Connection, loadImages: boolean) => ({
  queryKey: ['validatorMetadata', connection.rpcEndpoint, loadImages, voteAccount],
  queryFn: () => getValidatorMetadata(voteAccount, connection, loadImages),
  // Cache for 1 hour, but look again soon after a failed read.
  staleTime: (query: { state: { data?: ValidatorMetadata } }) =>
    query.state.data?.incomplete ? 0 : 1000 * 60 * 60,
});

export function useValidatorMetadata(voteAccount?: string) {
  const { connection } = useMultisigData();
  const { loadRemoteImages } = useLoadRemoteImages();

  return useQuery<ValidatorMetadata>({
    ...validatorQuery(voteAccount ?? '', connection, loadRemoteImages),
    enabled: !!voteAccount,
  });
}

/** Metadata by vote account. A validator is missing from the map until its own lookup is done. */
export function useValidatorsMetadata(voteAccounts: string[]) {
  const { connection } = useMultisigData();
  const { loadRemoteImages } = useLoadRemoteImages();

  return useQueries({
    queries: [...new Set(voteAccounts)].map((voteAccount) =>
      validatorQuery(voteAccount, connection, loadRemoteImages)
    ),
    combine: combineMetadata,
  });
}

function combineMetadata(results: UseQueryResult<ValidatorMetadata>[]) {
  return {
    data: new Map(results.flatMap(({ data }) => (data ? [[data.voteAccount, data] as const] : []))),
  };
}
