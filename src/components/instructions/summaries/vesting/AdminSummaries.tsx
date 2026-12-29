import React from 'react';
import { InstructionSummaryProps } from '@/lib/instructions/types';
import { AddressWithButtons } from '@/components/AddressWithButtons';
import { useNativeSymbol } from '@/hooks/useNativeSymbol';
import { getLiquidVaultPda, getTreasuryPda } from '@/lib/vesting/pdas';
import {
  VESTING_ERRORS,
  checkAccountFree,
  checkAdminGuards,
  checkCoverage,
  checkTreasuryAccount,
  checkVaultAccount,
  emptyPreflight,
} from '@/lib/vesting/preflight';
import { describeSchedule, scheduleName } from '@/lib/vesting/values';
import { netTransferTo, priorGrants, treasuryAbsence } from '@/lib/vesting/priorEffects';
import { isSelfHandover } from '@/lib/instructions/currentState';
import {
  DetailBlock,
  Field,
  NativeAmountField,
  PreflightBlock,
  SummaryShell,
  accountByName,
  useMatchNote,
  usePreflightHeadline,
  readPubkeyArg,
} from './shared';
import {
  treasuryFacts,
  useAccountExists,
  useVaultBalance,
  useVestingTreasury,
  useZeroDataRent,
} from './hooks';

/** `initialize_treasury` — one-time creation of the treasury and its schedule. */
export const VestingInitializeTreasurySummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  connection,
}) => {
  const treasuryPda = getTreasuryPda(instruction.programId).toBase58();
  // `init` fails if the treasury already exists; a failed read stays unverified.
  const { exists, loading } = useAccountExists(connection, treasuryPda);
  const schedule = scheduleName(instruction.args?.principal_schedule);
  const admin = accountByName(instruction, 'admin', 1);
  const vault = accountByName(instruction, 'liquid_vault', 4);

  const preflight = emptyPreflight();
  checkTreasuryAccount(
    preflight,
    accountByName(instruction, 'treasury', 0),
    getTreasuryPda(instruction.programId).toBase58()
  );
  checkAccountFree(preflight, exists, 'This deployment’s treasury');
  checkVaultAccount(preflight, null, vault, getLiquidVaultPda(instruction.programId).toBase58());
  const headline = usePreflightHeadline(preflight, loading, {
    subtitle:
      'Creates the treasury, fixes its principal schedule for good, and makes the signer admin',
    tone: 'purple',
  });

  return (
    <SummaryShell
      icon="🏦"
      title="Initialize Vesting Treasury"
      subtitle={headline.subtitle}
      tone={headline.tone}
    >
      <DetailBlock>
        <PreflightBlock preflight={preflight} loading={loading} />
        <Field
          label="Principal schedule"
          value={schedule ?? 'Unknown'}
          hint={`${describeSchedule(schedule)}. This cannot be changed after initialization.`}
        />
        {admin && <AddressWithButtons address={admin} label="Admin (signer)" />}
        {vault && <AddressWithButtons address={vault} label="Liquid vault" />}
      </DetailBlock>
    </SummaryShell>
  );
};

/** `pause(paused)` — freezes or resumes claims and grant changes. Works while paused. */
export const VestingPauseSummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  connection,
  priorInstructions,
}) => {
  const { treasury, loading } = useVestingTreasury(instruction, connection);
  const absence = treasuryAbsence(treasury, priorInstructions, instruction.programId);
  const pausing = instruction.args?.paused === true;
  const admin = accountByName(instruction, 'admin', 1);

  const preflight = emptyPreflight();
  checkTreasuryAccount(
    preflight,
    accountByName(instruction, 'treasury', 0),
    getTreasuryPda(instruction.programId).toBase58()
  );
  checkAdminGuards(preflight, treasuryFacts(treasury), admin, false, absence);
  const matchNote = useMatchNote(
    treasury?.paused === pausing,
    pausing ? 'stop all claims and grant changes' : 'reopen claims and grant changes'
  );
  const headline = usePreflightHeadline(preflight, loading, {
    subtitle:
      matchNote ??
      (pausing
        ? 'Stops all claims and every grant change until unpaused'
        : 'Reopens claims and grant changes'),
    tone: pausing ? 'red' : 'green',
  });

  return (
    <SummaryShell
      icon={pausing ? '⏸️' : '▶️'}
      title={pausing ? 'Pause Vesting' : 'Unpause Vesting'}
      subtitle={headline.subtitle}
      tone={headline.tone}
    >
      <DetailBlock>
        <PreflightBlock preflight={preflight} loading={loading} />
        {treasury && (
          <Field
            label="Current state"
            value={treasury.paused ? 'Paused' : 'Active'}
            tone={treasury.paused ? 'red' : 'green'}
          />
        )}
        <div className="text-xs text-muted-foreground">
          While paused, beneficiaries cannot claim and the admin cannot create, cancel or reassign
          grants or activate claims. Pause and admin transfer still work.
        </div>
        {admin && <AddressWithButtons address={admin} label="Admin" />}
      </DetailBlock>
    </SummaryShell>
  );
};

/** `transfer_admin(new_admin)` — immediate, single-step admin handover. Works while paused. */
export const VestingTransferAdminSummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  connection,
  priorInstructions,
}) => {
  const { treasury, loading } = useVestingTreasury(instruction, connection);
  const absence = treasuryAbsence(treasury, priorInstructions, instruction.programId);
  const newAdmin = readPubkeyArg(instruction.args?.new_admin);
  const signer = accountByName(instruction, 'admin', 1);
  const currentAdmin = treasury?.admin?.toBase58();

  const preflight = emptyPreflight();
  checkTreasuryAccount(
    preflight,
    accountByName(instruction, 'treasury', 0),
    getTreasuryPda(instruction.programId).toBase58()
  );
  checkAdminGuards(preflight, treasuryFacts(treasury), signer, false, absence);
  const toSelf = isSelfHandover(signer, newAdmin);
  const matchNote = useMatchNote(
    !toSelf && newAdmin !== undefined && newAdmin === currentAdmin,
    'hand full admin control to this key',
    'if the signer is the admin by then'
  );
  const headline = usePreflightHeadline(preflight, loading, {
    subtitle: toSelf
      ? 'The new admin is the signer, who must already be the admin, so this cannot change who the admin is'
      : (matchNote ?? 'Immediately hands full admin control of the vesting treasury to a new key'),
    tone: 'red',
  });

  return (
    <SummaryShell
      icon="🔑"
      title="Transfer Vesting Admin"
      subtitle={headline.subtitle}
      tone={headline.tone}
    >
      <DetailBlock>
        <PreflightBlock preflight={preflight} loading={loading} />
        {currentAdmin && (
          <Field
            label="Current admin"
            value={<span className="break-all text-xs">{currentAdmin}</span>}
          />
        )}
        {newAdmin && <AddressWithButtons address={newAdmin} label="New admin" />}
        <div className="text-xs text-muted-foreground">
          Takes effect at once, with no acceptance step. The new admin must be able to sign — for a
          Squads handoff use the multisig&apos;s vault address, not the multisig account. The admin
          creates, cancels and reassigns grants, activates claims and pauses the program.
        </div>
        {signer && <AddressWithButtons address={signer} label="Signer" />}
      </DetailBlock>
    </SummaryShell>
  );
};

/** `activate_claims` — one-way switch that opens claiming once the vault covers everything owed. */
export const VestingActivateClaimsSummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  connection,
  priorInstructions = [],
}) => {
  const nativeSymbol = useNativeSymbol();
  const { treasury, loading: treasuryLoading } = useVestingTreasury(instruction, connection);
  const facts = treasuryFacts(treasury);
  const signer = accountByName(instruction, 'admin', 1);
  const vault = accountByName(instruction, 'liquid_vault', 2) ?? facts?.liquidVault;
  const { balance, loading: balanceLoading } = useVaultBalance(connection, vault);
  const { rent, loading: rentLoading } = useZeroDataRent(connection);
  const loading = treasuryLoading || balanceLoading || rentLoading;

  // Earlier instructions in this proposal run first: top-ups into the vault and
  // grants created before activation.
  const vaultTopUp = vault ? netTransferTo(priorInstructions, vault) : null;
  const balanceBefore = balance !== null && vaultTopUp !== null ? balance + vaultTopUp : null;
  const earlierGrants = priorGrants(priorInstructions, instruction.programId).total;
  const required =
    facts?.outstanding != null && earlierGrants !== null && rent !== null
      ? facts.outstanding + earlierGrants + rent
      : null;

  const preflight = emptyPreflight();
  checkTreasuryAccount(
    preflight,
    accountByName(instruction, 'treasury', 0),
    getTreasuryPda(instruction.programId).toBase58()
  );
  checkAdminGuards(
    preflight,
    facts,
    signer,
    true,
    treasuryAbsence(treasury, priorInstructions, instruction.programId)
  );
  if (facts?.claimsActive) {
    preflight.rejections.push({
      error: 'InvalidState',
      code: VESTING_ERRORS.InvalidState,
      reason: 'Claims are already active',
    });
  }
  checkVaultAccount(
    preflight,
    facts,
    accountByName(instruction, 'liquid_vault', 2),
    getLiquidVaultPda(instruction.programId).toBase58()
  );
  checkCoverage(preflight, balanceBefore, required, 'everything owed plus rent');
  const headline = usePreflightHeadline(preflight, loading, {
    subtitle: 'Opens claiming for every grant. This is one-way: claims cannot be turned off again',
    tone: 'green',
  });

  return (
    <SummaryShell
      icon="🔓"
      title="Activate Claims"
      subtitle={headline.subtitle}
      tone={headline.tone}
    >
      <DetailBlock>
        <PreflightBlock preflight={preflight} loading={loading} />
        <NativeAmountField
          label="Owed (total outstanding)"
          lamports={facts?.outstanding}
          symbol={nativeSymbol}
        />
        <NativeAmountField
          label="Vault balance"
          lamports={balance}
          symbol={nativeSymbol}
          hint={
            required !== null
              ? `Must be at least owed + rent (${required.toLocaleString()} lamports)`
              : undefined
          }
        />
        {vaultTopUp !== null && vaultTopUp !== BigInt(0) && (
          <NativeAmountField
            label="Vault balance when this runs"
            lamports={balanceBefore}
            symbol={nativeSymbol}
            hint="Includes transfers into the vault by earlier instructions in this proposal"
          />
        )}
        {vault && <AddressWithButtons address={vault} label="Liquid vault" />}
      </DetailBlock>
    </SummaryShell>
  );
};
