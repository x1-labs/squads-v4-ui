import React from 'react';
import { Connection } from '@solana/web3.js';
import { AlertTriangle } from 'lucide-react';
import { InstructionSummaryProps } from '@/lib/instructions/types';
import { AddressWithButtons } from '@/components/AddressWithButtons';
import { isFinalProposalStatus } from '@/lib/preflight';
import { bufferNotices, readBuffer } from '@/lib/programBuffer';
import { useProposalStatus } from './proposalStatus';
import { useProgramAccount } from './useProgramAccount';

/**
 * Summary component for BPF Upgradeable Loader Upgrade instruction
 * Displays the program being upgraded and the buffer containing new code
 */
export const ProgramUpgradeSummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  connection,
}) => {
  const data = instruction.data as any;

  // Try to get addresses from instruction data first, fall back to accounts
  const programAddress = data?.program || instruction.accounts?.[1]?.pubkey;
  const bufferAddress = data?.buffer || instruction.accounts?.[2]?.pubkey;
  const programDataAddress = data?.programData || instruction.accounts?.[0]?.pubkey;
  const spillAddress = data?.spillAddress || instruction.accounts?.[3]?.pubkey;
  const authority = data?.authority || instruction.accounts?.[6]?.pubkey;

  if (!programAddress && !bufferAddress) {
    return (
      <div className="flex items-center gap-2">
        <span>Program Upgrade</span>
      </div>
    );
  }

  return (
    <div className="space-y-3 text-sm">
      {/* Header */}
      <div className="flex items-center gap-2">
        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-purple-500/20">
          <svg
            className="h-4 w-4 text-purple-500"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
            />
          </svg>
        </div>
        <div>
          <div className="font-semibold text-purple-600 dark:text-purple-400">Program Upgrade</div>
          <div className="text-xs text-muted-foreground">
            Deploying new program code from buffer
          </div>
        </div>
      </div>

      {/* Upgrade details */}
      <div className="space-y-2 rounded-lg border border-border/50 bg-muted/30 p-3">
        {programAddress && <AddressWithButtons address={programAddress} label="Program" />}
        {bufferAddress && <AddressWithButtons address={bufferAddress} label="Buffer" />}
        {programDataAddress && (
          <AddressWithButtons address={programDataAddress} label="Program Data" />
        )}
        {spillAddress && <AddressWithButtons address={spillAddress} label="Spill (Refund)" />}
        {authority && <AddressWithButtons address={authority} label="Authority" />}
      </div>

      {bufferAddress && (
        <BufferCheckBlock
          connection={connection}
          bufferAddress={bufferAddress}
          upgradeAuthority={authority}
        />
      )}
    </div>
  );
};

const NOTICE_CLASS = {
  red: 'border-red-500/50 bg-red-500/10 text-red-600 dark:text-red-400',
  amber: 'border-amber-500/50 bg-amber-500/10 text-amber-600 dark:text-amber-400',
};

/** Who can still change the code in the buffer, and the hash of that code. */
const BufferCheckBlock: React.FC<{
  connection: Connection;
  bufferAddress: string;
  upgradeAuthority?: string;
}> = ({ connection, bufferAddress, upgradeAuthority }) => {
  const status = useProposalStatus();
  // The loader closes the buffer when the upgrade runs, so a finished proposal has nothing to check.
  const finished = isFinalProposalStatus(status);
  // The status is in the key so that the buffer is read again after the vote.
  const { data: check, loading } = useProgramAccount(
    !finished && `${bufferAddress}:${status}`,
    () => readBuffer(connection, bufferAddress)
  );

  if (finished) {
    return (
      <div className="text-xs text-muted-foreground">
        Proposal is {status === 'Cancelled' ? 'canceled' : status?.toLowerCase()}. The buffer is
        checked only while a proposal can still execute.
      </div>
    );
  }
  if (loading || !check) {
    return <div className="text-xs text-muted-foreground">Reading the buffer account…</div>;
  }

  const notices = bufferNotices(check, upgradeAuthority, status !== undefined);
  return (
    <div className="space-y-2">
      {notices.map(({ tone, text }) => (
        <div
          key={text}
          className={`flex items-start gap-2 rounded-lg border p-3 font-medium ${NOTICE_CLASS[tone]}`}
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="min-w-0 break-words">{text}</span>
        </div>
      ))}
      {check.kind === 'buffer' && (
        <div className="space-y-2 rounded-lg border border-border/50 bg-muted/30 p-3">
          {check.authority && (
            <AddressWithButtons address={check.authority} label="Buffer authority" />
          )}
          {check.code && check.code.size > 0 && (
            <>
              <div className="grid grid-cols-[80px,1fr] gap-2">
                <span className="text-muted-foreground">Code hash:</span>
                <code className="break-all rounded bg-muted px-1.5 py-0.5 text-xs">
                  {check.code.sha256}
                </code>
              </div>
              <div className="text-xs text-muted-foreground">
                SHA-256 of the {check.code.size.toLocaleString()} program bytes in the buffer,
                without trailing zeros. Compare it with the output of{' '}
                <code>solana-verify get-executable-hash</code> for a build you verified. Do not use{' '}
                <code>sha256sum</code>: it includes the trailing zeros.
              </div>
            </>
          )}
          <div className="text-xs text-muted-foreground">
            Read when this page loaded. Reload the page to check again before you execute.
          </div>
        </div>
      )}
    </div>
  );
};
