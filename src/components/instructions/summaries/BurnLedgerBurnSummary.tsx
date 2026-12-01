import React from 'react';
import { InstructionSummaryProps } from '@/lib/instructions/types';
import { formatNativeAmount, formatTokenAmount } from '@/lib/utils/formatters';
import { useNativeSymbol } from '@/hooks/useNativeSymbol';
import { AddressWithButtons } from '@/components/AddressWithButtons';
import { toBigInt } from '@/lib/utils/anchorValues';
import {
  INCINERATOR,
  burnKind,
  campaignTag,
  describeBurnKind,
  splitRecordId,
} from '@/lib/burnLedger/values';
import { DetailBlock, Field, SummaryShell, accountByName } from './shared';

/**
 * burn-ledger `burn`: sends lamports from the authority to the incinerator and
 * writes a BurnRecord. The program rejects a zero amount, a malformed campaign
 * and any destination other than the incinerator, so those show in red.
 */
export const BurnLedgerBurnSummary: React.FC<InstructionSummaryProps> = ({ instruction }) => {
  const symbol = useNativeSymbol();
  const args = instruction.args ?? {};

  const amount = toBigInt(args.amount);
  const campaign = campaignTag(args.campaign);
  const kind = burnKind(args.kind);
  const id = toBigInt(args.id);
  const idParts = splitRecordId(args.id);

  const authority = accountByName(instruction, 'authority', 0);
  const source = accountByName(instruction, 'source', 1);
  const record = accountByName(instruction, 'record', 5);
  const incinerator = accountByName(instruction, 'incinerator', 6);

  const zero = amount === BigInt(0);
  const badDestination = !!incinerator && incinerator !== INCINERATOR;
  const rejected = zero || !campaign || badDestination;

  const rounded = amount === null ? 'unknown amount' : formatNativeAmount(amount, symbol);
  const exact = amount === null ? undefined : formatTokenAmount(amount, 9, symbol);

  return (
    <SummaryShell
      icon="🔥"
      title={`Burn ${rounded}`}
      subtitle={
        rejected
          ? 'The program would reject this instruction — see below'
          : `Sends to the incinerator and records it${campaign ? ` under ${campaign}` : ''}. This cannot be undone.`
      }
      tone="red"
    >
      <DetailBlock>
        <Field
          label="Amount"
          value={exact ?? '—'}
          hint={amount === null ? undefined : `${amount.toLocaleString()} lamports`}
          tone={zero ? 'red' : undefined}
        />
        <Field
          label="Campaign"
          value={campaign ?? 'invalid'}
          hint={
            campaign ? undefined : 'Must be 1-16 printable ASCII characters, padded with zero bytes'
          }
          tone={campaign ? undefined : 'red'}
        />
        <Field label="Kind" value={kind ?? 'unknown'} hint={describeBurnKind(kind)} />
        <Field
          label="Record ID"
          value={id === null ? '—' : id.toString()}
          hint={
            idParts
              ? `xnt-burn numbering: Squads transaction ${idParts.txIndex}, burn ${idParts.position}`
              : undefined
          }
        />
      </DetailBlock>
      {authority && <AddressWithButtons address={authority} label="Burned by" />}
      {source && source !== authority && <AddressWithButtons address={source} label="Source" />}
      {incinerator && <AddressWithButtons address={incinerator} label="To" />}
      {badDestination && <Field label="Will be rejected" value="Not the incinerator" tone="red" />}
      {record && <AddressWithButtons address={record} label="Record" />}
    </SummaryShell>
  );
};
