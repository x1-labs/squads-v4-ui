import React from 'react';
import { InstructionSummaryProps } from '@/lib/instructions/types';
import { AddressWithButtons } from '@/components/AddressWithButtons';

/** Summary for all four stake instructions that change an authority. */
export const StakeAuthorizeSummary: React.FC<InstructionSummaryProps> = ({ instruction }) => {
  const { authorizeType, newAuthority } = instruction.args;
  const stakeAccount = instruction.accounts[0]?.pubkey;

  if (!authorizeType) {
    return <div>Change stake authority. The details could not be read.</div>;
  }

  // An unknown role can be the withdrawer, who controls the funds.
  const isStaker = authorizeType === 'Staker';

  return (
    <div className="space-y-2 text-sm">
      <div
        className={`font-semibold ${isStaker ? 'text-purple-600 dark:text-purple-400' : 'text-red-600 dark:text-red-400'}`}
      >
        Change Stake {authorizeType}
      </div>
      <div className="space-y-1.5">
        {stakeAccount && <AddressWithButtons address={stakeAccount} label="Stake" />}
        {newAuthority ? (
          <AddressWithButtons address={newAuthority} label="New" />
        ) : (
          <div>The new authority could not be read.</div>
        )}
      </div>
    </div>
  );
};
