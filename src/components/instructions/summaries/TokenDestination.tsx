import React from 'react';
import { AddressWithButtons } from '@/components/AddressWithButtons';
import { DestinationCheck, DestinationNotice } from '@/lib/token/tokenDestination';

const NOTICE_TONE: Record<DestinationNotice['tone'], string> = {
  red: 'font-medium text-red-600 dark:text-red-400',
  amber: 'text-amber-600 dark:text-amber-400',
  gray: 'text-xs text-muted-foreground',
};

/**
 * The token account an instruction pays into, always next to the wallet that
 * owns it, with whatever an approver should know before trusting that owner.
 */
export const TokenDestination: React.FC<{
  address: string;
  check: DestinationCheck;
  loading: boolean;
}> = ({ address, check, loading }) => (
  <div className="space-y-1.5">
    <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">To</div>
    {!loading && check.owner && (
      <AddressWithButtons
        address={check.owner}
        label={check.fromProposal ? 'Owner' : 'Current owner'}
      />
    )}
    <AddressWithButtons address={address} label="Token account" />
    {loading ? (
      <div className="text-xs text-muted-foreground">Checking who owns this token account…</div>
    ) : (
      <>
        {check.fromProposal && (
          <div className="text-xs text-muted-foreground">
            An earlier instruction in this proposal creates this token account for the owner shown.
          </div>
        )}
        {check.notices.map((notice) => (
          <p key={notice.text} className={`break-words ${NOTICE_TONE[notice.tone]}`}>
            {notice.text}
          </p>
        ))}
      </>
    )}
  </div>
);
