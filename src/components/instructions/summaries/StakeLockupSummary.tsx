import React from 'react';
import { InstructionSummaryProps } from '@/lib/instructions/types';
import { AddressWithButtons } from '@/components/AddressWithButtons';

/** Summary for the stake instructions that set a lockup. */
export const StakeLockupSummary: React.FC<InstructionSummaryProps> = ({ instruction }) => {
  const lockup = instruction.args.lockup;
  const stakeAccount = instruction.accounts[0]?.pubkey;

  if (!lockup) {
    return <div>Set stake lockup. The details could not be read.</div>;
  }

  return (
    <div className="space-y-2 text-sm">
      <div className="font-semibold text-red-600 dark:text-red-400">Set Stake Lockup</div>
      <div className="space-y-1.5">
        {stakeAccount && <AddressWithButtons address={stakeAccount} label="Stake" />}
        <div className="grid grid-cols-[80px,1fr] gap-2">
          <span className="text-muted-foreground">Date:</span>
          <span className="font-medium">{lockup.unlockDate}</span>
        </div>
        <div className="grid grid-cols-[80px,1fr] gap-2">
          <span className="text-muted-foreground">Epoch:</span>
          <span className="font-medium">{lockup.epoch}</span>
        </div>
        {lockup.custodian === 'Not changed' ? (
          <div className="grid grid-cols-[80px,1fr] gap-2">
            <span className="text-muted-foreground">Custodian:</span>
            <span className="font-medium">Not changed</span>
          </div>
        ) : (
          <AddressWithButtons address={lockup.custodian} label="Custodian" />
        )}
      </div>
    </div>
  );
};
