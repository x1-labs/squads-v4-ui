import React from 'react';
import { InstructionSummaryProps } from '@/lib/instructions/types';
import { AddressWithButtons } from '@/components/AddressWithButtons';

/** Summary for all four vote instructions that change an authority. */
export const VoteAuthorizeSummary: React.FC<InstructionSummaryProps> = ({ instruction }) => {
  const { authorityType, voteAccount, newAuthority, authority, authorityBase } = instruction.args;

  if (!authorityType) {
    return <div>Change vote account authority. The details could not be read.</div>;
  }

  // An unknown role can be the withdrawer, who controls the whole account.
  const isVoter = authorityType === 'Voter';
  const signer = authority ?? authorityBase;

  return (
    <div className="space-y-2 text-sm">
      <div
        className={`font-semibold ${isVoter ? 'text-blue-600 dark:text-blue-400' : 'text-red-600 dark:text-red-400'}`}
      >
        Change Authorized {authorityType}
      </div>
      <div className="space-y-1.5">
        {voteAccount && <AddressWithButtons address={voteAccount} label="Validator" />}
        {newAuthority ? (
          <AddressWithButtons address={newAuthority} label="New" />
        ) : (
          <div>The new authority could not be read.</div>
        )}
        {signer && <AddressWithButtons address={signer} label="Signer" />}
      </div>
    </div>
  );
};
