import React from 'react';
import { InstructionSummaryProps } from '@/lib/instructions/types';
import { formatNativeAmount, formatTokenAmount } from '@/lib/utils/formatters';
import { useNativeSymbol } from '@/hooks/useNativeSymbol';
import { AddressWithButtons } from '@/components/AddressWithButtons';
import { StakeNotice } from '@/components/staking/StakeNotice';
import { isFinalProposalStatus } from '@/lib/preflight';
import { changesAccount } from '@/lib/staking/stakeInstructions';
import { fetchExactLamports } from '@/lib/staking/withdrawCheck';
import { useProposalStatus } from './proposalStatus';
import { useProgramAccount } from './useProgramAccount';

/**
 * Summary component for System CreateAccountWithSeed instructions
 */
export const CreateAccountWithSeedSummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  connection,
  priorInstructions,
}) => {
  const nativeSymbol = useNativeSymbol();
  // Get the create account details from args
  const lamports = instruction.args?.lamports;
  const owner = instruction.args?.owner;
  const seed = instruction.args?.seed;

  // Get accounts
  const fundingAccount = instruction.accounts?.[0]?.pubkey;
  const createdAccount = instruction.accounts?.[1]?.pubkey;

  // The System program creates an account only at an address without lamports.
  const pending = !isFinalProposalStatus(useProposalStatus());
  const { data: existing } = useProgramAccount<bigint | 'failed'>(
    pending &&
      !!createdAccount &&
      !changesAccount(createdAccount, priorInstructions) &&
      createdAccount,
    () => fetchExactLamports(connection.rpcEndpoint, createdAccount!).catch(() => 'failed' as const)
  );

  if (!lamports) {
    return null;
  }

  // Check if this is a stake account creation (owner is Stake Program)
  const isStakeAccount = owner === 'Stake11111111111111111111111111111111111111';

  return (
    <div className="space-y-2 text-sm">
      <div className="font-semibold text-blue-600 dark:text-blue-400">
        {isStakeAccount ? 'Create Stake Account' : 'Create Account With Seed'}
      </div>
      <div className="space-y-1.5">
        <div className="grid grid-cols-[80px,1fr] gap-2">
          <span className="text-muted-foreground">Amount:</span>
          <span className="font-medium">{formatNativeAmount(lamports, nativeSymbol)}</span>
        </div>
        {createdAccount && <AddressWithButtons address={createdAccount} label="New Account" />}
        {fundingAccount && <AddressWithButtons address={fundingAccount} label="Funding" />}
        {seed && (
          <div className="grid grid-cols-[80px,1fr] gap-2">
            <span className="text-muted-foreground">Seed:</span>
            <span className="font-mono text-xs">{seed}</span>
          </div>
        )}
      </div>
      {pending && existing === 'failed' && (
        <StakeNotice tone="amber">
          Could not check that the address of the new account is still empty.
        </StakeNotice>
      )}
      {pending && typeof existing === 'bigint' && existing > 0n && (
        <StakeNotice tone="red">
          This proposal will fail: the address of the new account already holds{' '}
          {formatTokenAmount(existing, 9, nativeSymbol)}, and this instruction needs an empty
          address. Anyone can send lamports there. Propose it again to use a new address.
        </StakeNotice>
      )}
    </div>
  );
};
