import React, { useEffect, useState } from 'react';
import { InstructionSummaryProps } from '@/lib/instructions/types';
import { formatNativeAmount, formatTokenAmount } from '@/lib/utils/formatters';
import { useNativeSymbol } from '@/hooks/useNativeSymbol';
import { AddressWithButtons } from '@/components/AddressWithButtons';
import { Connection, PublicKey, StakeProgram } from '@solana/web3.js';
import { useValidatorMetadata } from '@/hooks/useValidatorMetadata';
import { ValidatorDisplay } from '@/components/staking/ValidatorDisplay';
import { StakeNotice } from '@/components/staking/StakeNotice';
import { isFinalProposalStatus } from '@/lib/preflight';
import { changesAccount } from '@/lib/staking/stakeInstructions';
import { checkWithdrawAmount, fetchExactLamports } from '@/lib/staking/withdrawCheck';
import { useProposalStatus } from './proposalStatus';
import { useProgramAccount } from './useProgramAccount';

/** Compares the proposed amount with the balance now. `failed` when a read failed. */
async function loadWithdrawCheck(connection: Connection, stakeAccount: string, amount: bigint) {
  try {
    const [balance, parsed, currentReserve] = await Promise.all([
      fetchExactLamports(connection.rpcEndpoint, stakeAccount),
      connection.getParsedAccountInfo(new PublicKey(stakeAccount)),
      connection.getMinimumBalanceForRentExemption(StakeProgram.space),
    ]);
    const stored = (parsed.value?.data as any)?.parsed?.info?.meta?.rentExemptReserve;
    const reserves = [BigInt(currentReserve), BigInt(stored ?? currentReserve)];
    const reserve = reserves[0] > reserves[1] ? reserves[0] : reserves[1];
    return { ...checkWithdrawAmount({ amount, balance, reserves }), balance, reserve };
  } catch (error) {
    console.warn('Failed to check the stake withdrawal:', error);
    return 'failed' as const;
  }
}

/**
 * Summary component for Stake Withdraw instructions
 */
export const WithdrawStakeSummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  connection,
  priorInstructions,
}) => {
  const nativeSymbol = useNativeSymbol();
  const [voteAccount, setVoteAccount] = useState<string | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(true);

  // Get the withdrawal amount and accounts from the instruction
  const lamports = instruction.args?.lamports;
  const stakeAccount = instruction.accounts?.[0]?.pubkey;
  const recipient = instruction.accounts?.[1]?.pubkey;

  // Fetch validator metadata
  const { data: validatorMetadata } = useValidatorMetadata(voteAccount);

  useEffect(() => {
    const fetchStakeAccountInfo = async () => {
      if (!stakeAccount) {
        setIsLoading(false);
        return;
      }

      try {
        const stakeAccountPubkey = new PublicKey(stakeAccount);

        // Fetch stake account info (parsed)
        const accountInfo = await connection.getParsedAccountInfo(stakeAccountPubkey);
        if (accountInfo.value) {
          // Get validator from parsed data
          const parsedData = accountInfo.value.data as any;
          if (parsedData?.parsed?.info?.stake?.delegation?.voter) {
            setVoteAccount(parsedData.parsed.info.stake.delegation.voter);
          }
        }
      } catch (error) {
        console.error('Failed to fetch stake account info:', error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchStakeAccountInfo();
  }, [stakeAccount, connection]);

  const pending = !isFinalProposalStatus(useProposalStatus());
  const changedEarlier = !!stakeAccount && changesAccount(stakeAccount, priorInstructions);
  const { data: check } = useProgramAccount(
    pending && !changedEarlier && !!lamports && !!stakeAccount && `${stakeAccount}:${lamports}`,
    () => loadWithdrawCheck(connection, stakeAccount!, BigInt(lamports))
  );

  if (!lamports || !stakeAccount) {
    return null;
  }

  return (
    <div className="space-y-2 text-sm">
      <div className="font-semibold text-blue-600 dark:text-blue-400">Withdraw Stake</div>
      <div className="space-y-1.5">
        <div className="grid grid-cols-[80px,1fr] gap-2">
          <span className="text-muted-foreground">Amount:</span>
          <span className="font-medium">{formatNativeAmount(lamports, nativeSymbol)}</span>
        </div>
        <AddressWithButtons address={stakeAccount} label="Stake Account" />
        {voteAccount && !isLoading && (
          <div className="grid grid-cols-[80px,1fr] gap-2">
            <span className="text-muted-foreground">Validator:</span>
            <ValidatorDisplay voteAccount={voteAccount} metadata={validatorMetadata} />
          </div>
        )}
        {recipient && <AddressWithButtons address={recipient} label="To" />}
      </div>
      {pending && changedEarlier && (
        <StakeNotice tone="muted">
          Earlier steps in this proposal change this account, so the amount is not checked against
          its balance.
        </StakeNotice>
      )}
      {pending && check && <WithdrawCheckNotice check={check} />}
    </div>
  );
};

const WithdrawCheckNotice: React.FC<{
  check: Awaited<ReturnType<typeof loadWithdrawCheck>>;
}> = ({ check }) => {
  const nativeSymbol = useNativeSymbol();
  const exact = (lamports: bigint) => formatTokenAmount(lamports, 9, nativeSymbol);

  if (check === 'failed') {
    return (
      <StakeNotice tone="amber">
        Could not read the balance of the stake account, so the amount is not checked.
      </StakeNotice>
    );
  }
  switch (check.outcome) {
    case 'closes':
      return (
        <StakeNotice tone="muted">
          This is the full balance now. If the stake is fully inactive, the withdrawal closes the
          account. If anyone sends lamports to the account before this executes, the whole proposal
          can fail.
        </StakeNotice>
      );
    case 'partial':
      return (
        <StakeNotice tone="muted">
          This leaves {exact(check.remaining)} in the stake account.
        </StakeNotice>
      );
    case 'missing':
      return (
        <StakeNotice tone="red">
          This proposal will fail: the stake account no longer exists.
        </StakeNotice>
      );
    case 'tooMuch':
      return (
        <StakeNotice tone="red">
          This proposal will fail: the stake account holds only {exact(check.balance!)}.
        </StakeNotice>
      );
    default:
      return (
        <StakeNotice tone={check.outcome === 'fails' ? 'red' : 'amber'}>
          <p className="font-medium">
            {check.outcome === 'fails' ? 'This proposal will fail' : 'This proposal may fail'}: the
            stake account holds {exact(check.remaining)} more than this withdrawal.
          </p>
          <p className="mt-1">
            To close the account, the amount must be exactly its balance ({exact(check.balance!)}).
            The balance goes up when anyone sends lamports to the account.
          </p>
          <p className="mt-1">
            Propose the withdrawal again, or withdraw less and leave the rent reserve of{' '}
            {exact(check.reserve)} in the account. The second way also works if the balance goes up
            again.
          </p>
        </StakeNotice>
      );
  }
};
