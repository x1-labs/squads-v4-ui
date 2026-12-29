import React from 'react';
import { InstructionSummaryProps } from '@/lib/instructions/types';
import { AddressWithButtons } from '@/components/AddressWithButtons';

export const UpdateCommissionSummary: React.FC<InstructionSummaryProps> = ({ instruction }) => {
  const info = instruction.args;

  if (info.commission === undefined) {
    return (
      <div className="flex items-center gap-2">
        <span>Update validator commission. The new commission could not be read.</span>
      </div>
    );
  }

  return (
    <div className="space-y-2 text-sm">
      <div className="font-semibold text-purple-600 dark:text-purple-400">
        Update Commission to {info.commission}%
      </div>
      {info.voteAccount && (
        <div className="space-y-1.5">
          <AddressWithButtons address={info.voteAccount} label="Validator" />
        </div>
      )}
    </div>
  );
};
