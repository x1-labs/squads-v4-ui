import { useQuery } from '@tanstack/react-query';
import { useMultisigData } from './useMultisigData';
import { getStakeOnlyAccounts } from '@/lib/staking/validatorStakeUtils';

/**
 * Stake accounts that the vault can delegate but not withdraw. A query of its
 * own, because anyone can create such accounts: when there are too many for the
 * RPC, only this list fails. The key starts like the one of `useStakeAccounts`,
 * so both reload after a proposal.
 */
export function useStakeOnlyAccounts() {
  const { connection, rpcUrl, multisigAddress, multisigVault, vaultIndex } = useMultisigData();

  return useQuery({
    queryKey: [
      'stakeAccounts',
      multisigAddress,
      vaultIndex,
      'stakeOnly',
      rpcUrl,
      multisigVault?.toBase58(),
    ],
    queryFn: () => getStakeOnlyAccounts(connection, multisigVault!),
    enabled: !!multisigVault,
    staleTime: 5 * 60 * 1000,
  });
}
