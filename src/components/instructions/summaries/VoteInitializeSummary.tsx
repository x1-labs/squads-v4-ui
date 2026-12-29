import React from 'react';
import { InstructionSummaryProps } from '@/lib/instructions/types';
import { AddressWithButtons } from '@/components/AddressWithButtons';

/** Summary for the vote instruction that sets up a new vote account. */
export const VoteInitializeSummary: React.FC<InstructionSummaryProps> = ({ instruction }) => {
  const { voteAccount, nodeAccount, authorizedVoter, authorizedWithdrawer, commission } =
    instruction.args;

  if (commission === undefined) {
    return <div>Initialize vote account. The details could not be read.</div>;
  }

  return (
    <div className="space-y-2 text-sm">
      <div className="font-semibold text-blue-600 dark:text-blue-400">Initialize Vote Account</div>
      <div className="space-y-1.5">
        {voteAccount && <AddressWithButtons address={voteAccount} label="Validator" />}
        <AddressWithButtons address={nodeAccount} label="Identity" />
        <AddressWithButtons address={authorizedVoter} label="Voter" />
        <AddressWithButtons address={authorizedWithdrawer} label="Withdrawer" />
        <div className="grid grid-cols-[80px,1fr] gap-2">
          <span className="text-muted-foreground">Commission:</span>
          <span className="font-medium">{commission}%</span>
        </div>
      </div>
    </div>
  );
};
