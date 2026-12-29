import React from 'react';
import { InstructionSummaryProps } from '@/lib/instructions/types';
import { formatNativeAmount } from '@/lib/utils/formatters';
import { useNativeSymbol } from '@/hooks/useNativeSymbol';
import { AddressWithButtons } from '@/components/AddressWithButtons';
import { useValidatorMetadata } from '@/hooks/useValidatorMetadata';
import { ValidatorDisplay } from '@/components/staking/ValidatorDisplay';
import { isFinalProposalStatus } from '@/lib/preflight';
import { delegatedBalance, priorFunding } from '@/lib/staking/stakeInstructions';
import { fetchExactLamports } from '@/lib/staking/withdrawCheck';
import { useProposalStatus } from './proposalStatus';
import { useProgramAccount } from './useProgramAccount';

const UNKNOWN_AMOUNT = {
  unread: 'Could not read the balance of the stake account',
  missing: 'The stake account does not exist',
  changed: 'Depends on earlier steps in this proposal',
};

/**
 * Summary component for Stake Delegate instructions
 */
export const DelegateStakeSummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  connection,
  priorInstructions,
}) => {
  const nativeSymbol = useNativeSymbol();
  // Get the stake account and vote account from the instruction
  const stakeAccount = instruction.args?.stakeAccount || instruction.accounts?.[0]?.pubkey;
  const voteAccount = instruction.args?.voteAccount || instruction.accounts?.[1]?.pubkey;

  // Fetch validator metadata
  const { data: validatorMetadata } = useValidatorMetadata(voteAccount);

  const final = isFinalProposalStatus(useProposalStatus());
  const { data: live, loading } = useProgramAccount<{ lamports?: bigint | null }>(
    stakeAccount,
    () =>
      fetchExactLamports(connection.rpcEndpoint, stakeAccount)
        .then((lamports) => ({ lamports }))
        .catch(() => ({}))
  );

  if (!stakeAccount || !voteAccount) {
    return null;
  }

  const balance = delegatedBalance(
    live?.lamports,
    priorFunding(stakeAccount, priorInstructions),
    final
  );

  return (
    <div className="space-y-2 text-sm">
      <div className="font-semibold text-green-600 dark:text-green-400">Delegate Stake</div>
      <div className="space-y-1.5">
        <div className="grid grid-cols-[80px,1fr] gap-2">
          <span className="text-muted-foreground">Amount:</span>
          {loading ? (
            <span className="text-xs text-muted-foreground">Loading...</span>
          ) : balance.known ? (
            <span className="font-medium">
              {formatNativeAmount(balance.lamports, nativeSymbol)}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">{UNKNOWN_AMOUNT[balance.reason]}</span>
          )}
        </div>
        <AddressWithButtons address={stakeAccount} label="Stake Account" />
        <div className="grid grid-cols-[80px,1fr] gap-2">
          <span className="text-muted-foreground">Validator:</span>
          <ValidatorDisplay voteAccount={voteAccount} metadata={validatorMetadata} />
        </div>
      </div>
    </div>
  );
};
