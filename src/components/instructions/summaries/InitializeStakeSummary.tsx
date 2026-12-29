import React from 'react';
import { InstructionSummaryProps } from '@/lib/instructions/types';
import { AddressWithButtons } from '@/components/AddressWithButtons';
import { StakeNotice } from '@/components/staking/StakeNotice';
import { describeLockup, LockupArgs, readInitializeStake } from '@/lib/staking/stakeInstructions';

/**
 * Summary component for Stake Initialize instructions. The withdrawer owns the
 * funds, and a lockup can freeze them, so both are always shown.
 */
export const InitializeStakeSummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  priorInstructions,
}) => {
  const { stakeAccount, staker, withdrawer, funders, withdrawerFunds, lockup } =
    readInitializeStake(instruction, priorInstructions);

  if (!stakeAccount) {
    return null;
  }

  return (
    <div className="space-y-2 text-sm">
      <div className="font-semibold text-cyan-600 dark:text-cyan-400">Initialize Stake</div>
      <div className="space-y-1.5">
        <AddressWithButtons address={stakeAccount} label="Stake Account" />
        {funders.map((funder) => (
          <AddressWithButtons key={funder} address={funder} label="Funded by" />
        ))}
        {staker && <AddressWithButtons address={staker} label="Staker" />}
        {withdrawer && <AddressWithButtons address={withdrawer} label="Withdrawer" />}
        {lockup !== undefined && (
          <div className="grid grid-cols-[80px,1fr] gap-2">
            <span className="text-muted-foreground">Lockup:</span>
            <span className="break-words font-medium">
              {lockup ? `Until ${describeLockup(lockup)}` : 'This instruction sets no lockup'}
            </span>
          </div>
        )}
        {lockup?.custodian && <AddressWithButtons address={lockup.custodian} label="Custodian" />}
      </div>
      {(!staker || !withdrawer || lockup === undefined) && (
        <StakeNotice tone="red">
          The staker, the withdrawer or the lockup could not be read. Check them before you approve.
        </StakeNotice>
      )}
      {withdrawerFunds === false && (
        <StakeNotice tone="red">
          {funders.length === 1
            ? 'The withdrawer is not the account that funds this stake.'
            : 'More than one account funds this stake.'}{' '}
          The withdrawer can take out all of it.
        </StakeNotice>
      )}
      {withdrawer && withdrawerFunds === null && (
        <StakeNotice tone="amber">
          The earlier steps of this proposal do not show who funds this account. The withdrawer can
          take out all of the stake, so check that it is your vault.
        </StakeNotice>
      )}
      {lockup && <LockupNotice lockup={lockup} withdrawer={withdrawer} />}
    </div>
  );
};

const LockupNotice: React.FC<{ lockup: LockupArgs; withdrawer?: string }> = ({
  lockup,
  withdrawer,
}) => {
  if (lockup.custodian && lockup.custodian === withdrawer) {
    return (
      <StakeNotice tone="amber">
        This stake is locked. The withdrawer is also the custodian, so it can sign to withdraw
        earlier.
      </StakeNotice>
    );
  }
  return (
    <StakeNotice tone="red">
      {lockup.custodian
        ? 'This stake is locked. Before the lockup ends, nobody can withdraw without the signature of the custodian, and the custodian can make the lockup longer.'
        : 'This stake is locked. Nobody can withdraw it before the lockup ends.'}
    </StakeNotice>
  );
};
