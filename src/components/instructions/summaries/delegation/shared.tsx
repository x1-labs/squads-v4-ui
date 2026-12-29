import React from 'react';
import { AddressWithButtons } from '@/components/AddressWithButtons';
import { useValidatorMetadata } from '@/hooks/useValidatorMetadata';
import { isFinalProposalStatus } from '@/lib/preflight';
import { Field, Tone, useCautiousTone } from '../shared';
import { useProposalStatus } from '../proposalStatus';
import type { DelegationValidatorTarget } from './hooks';

export * from '../shared';

/**
 * Headline for an instruction on an existing validator record. Without a record
 * the card cannot say who is affected, so the headline must say that.
 */
export function useValidatorHeadline(
  { record, mismatch, loading }: DelegationValidatorTarget,
  normal: { subtitle: string; tone: Tone }
): { subtitle: string; tone: Tone } {
  const status = useProposalStatus();
  const tone = useCautiousTone(normal.tone, record, loading);
  if (isFinalProposalStatus(status)) return normal;
  if (loading) {
    const checking = normal.subtitle.endsWith('…') ? '' : '. Checking which validator this is…';
    return { subtitle: `${normal.subtitle}${checking}`, tone };
  }
  if (mismatch) {
    return { subtitle: 'The vote account and the validator record do not match', tone: 'red' };
  }
  if (record) return normal;
  return {
    subtitle:
      record === null
        ? `Unknown validator: no record exists at this address now. ${normal.subtitle}`
        : `Unknown validator: its record could not be read. ${normal.subtitle}`,
    tone,
  };
}

/**
 * Identifies the validator an instruction acts on: gossip name when the Config
 * program has one, plus the vote account and the program's record for it.
 */
export const ValidatorTarget: React.FC<{
  target: DelegationValidatorTarget;
  /** The instruction creates the record, so a missing one is expected. */
  creates?: boolean;
}> = ({ target, creates = false }) => {
  const { voteAccount, validatorPda, record, mismatch, loading } = target;
  const { data: metadata } = useValidatorMetadata(voteAccount);
  const canStillRun = !isFinalProposalStatus(useProposalStatus());

  let problem: string | null = null;
  if (mismatch) {
    problem = 'The vote account does not belong to this record address.';
  } else if (!creates && !loading && record === null) {
    problem = canStillRun
      ? 'No validator is registered at this record address now. If one registers before this is executed, the proposal applies to it.'
      : 'No validator is registered at this record address now.';
  } else if (!creates && !loading && record === undefined) {
    problem = 'The validator record could not be read, so its current state is not known.';
  }

  return (
    <>
      {problem && (
        <div
          className={`rounded border p-2 text-xs font-semibold ${
            mismatch
              ? 'border-red-500/50 text-red-600 dark:text-red-400'
              : 'border-amber-500/50 text-amber-600 dark:text-amber-400'
          }`}
        >
          {problem}
        </div>
      )}
      {!voteAccount && !loading && <Field label="Vote" value="Not known" tone="amber" />}
      {metadata?.name && (
        <div className="flex items-center gap-2">
          {metadata.avatarUrl && (
            <img
              src={metadata.avatarUrl}
              alt={metadata.name}
              className="h-5 w-5 rounded-full"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          )}
          <span className="font-medium">{metadata.name}</span>
        </div>
      )}
      {voteAccount && <AddressWithButtons address={voteAccount} label="Vote" />}
      {validatorPda && <AddressWithButtons address={validatorPda} label="Record" />}
    </>
  );
};
