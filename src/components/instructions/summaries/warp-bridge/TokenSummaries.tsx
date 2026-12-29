import React from 'react';
import { InstructionSummaryProps } from '@/lib/instructions/types';
import { isFinalProposalStatus } from '@/lib/preflight';
import { AddressWithButtons } from '@/components/AddressWithButtons';
import {
  decodeSymbol,
  formatBaseUnits,
  formatBps,
  formatDuration,
  formatLimit,
  formatTokenUnits,
  toBigInt,
} from '@/lib/warpBridge/values';
import {
  BridgeTokenTarget,
  DetailBlock,
  Field,
  ReadNotice,
  SummaryShell,
  Tone,
  ValueChange,
  accountByName,
  readPubkeyArg,
  BridgePreflightBlock,
  useCautiousTone,
  useMatchNote,
  usePreflightHeadline,
} from './shared';
import { useProposalStatus } from '../proposalStatus';
import { useBridgeFacts, useBridgeToken, useBridgeVault, useMintInfo } from './hooks';
import {
  PreflightResult,
  checkAuthority,
  checkPda,
  checkTokenLimits,
  emptyPreflight,
  instructionIs,
  reject,
  resolveRolesSlot,
} from '@/lib/warpBridge/preflight';
import {
  getBridgeRolesPda,
  getBridgeVaultPda,
  getTokenRegistryPda,
} from '@/lib/warpBridge/accounts';
import {
  compareMintDecimals,
  describeCollectorChange,
  describeVaultChange,
  isUnsetKey,
} from '@/lib/warpBridge/tokenChecks';

/** True when a submitted value differs from what is already on chain. */
function differs(submitted: unknown, current: unknown): boolean {
  if (typeof submitted === 'boolean' || typeof current === 'boolean') {
    return Boolean(submitted) !== Boolean(current);
  }
  const left = toBigInt(submitted);
  const right = toBigInt(current);
  if (left !== null && right !== null) return left !== right;
  return String(submitted) !== String(current);
}

/**
 * `register_token` — adds a token to the bridge registry, which is what makes
 * it bridgeable at all.
 */
export const BridgeRegisterTokenSummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  connection,
}) => {
  const { localMint, registry, loading } = useBridgeToken(instruction, connection);
  const mint = useMintInfo(connection, localMint);
  const admin = accountByName(instruction, 'admin', 2);

  const isNative = instruction.args?.is_native ?? null;
  const decimals =
    typeof instruction.args?.decimals === 'number' ? instruction.args.decimals : null;
  const symbol = typeof instruction.args?.symbol === 'string' ? instruction.args.symbol : null;
  const check = compareMintDecimals(decimals, mint);
  // The cap is in base units, so only the mint's own decimals give its real size.
  const capDecimals = mint.state === 'found' ? mint.decimals : null;
  const dailyCap = toBigInt(instruction.args?.daily_cap);
  // Once executed, the entry on chain is the one this proposal created.
  const isFinal = isFinalProposalStatus(useProposalStatus());
  const alreadyRegistered = Boolean(registry) && !isFinal;
  const known = useCautiousTone(
    'cyan',
    registry !== undefined && check.status === 'match' ? true : undefined,
    loading
  );

  return (
    <SummaryShell
      icon="🪙"
      title="Register Token"
      subtitle={
        alreadyRegistered
          ? `${symbol ?? 'This token'} is already registered — re-registering will fail`
          : check.status === 'mismatch'
            ? 'Registers this token with the wrong decimals — see below'
            : `Makes ${symbol ?? 'a new token'} bridgeable${check.status === 'unknown' ? `. ${check.text}` : ''}`
      }
      tone={check.status === 'mismatch' ? 'red' : alreadyRegistered ? 'amber' : known}
    >
      <DetailBlock>
        {registry !== null && (
          <ReadNotice what="token registry entry" value={registry} loading={loading} />
        )}
        {localMint && <AddressWithButtons address={localMint} label="Mint" />}
        <Field
          label="Symbol"
          value={symbol ?? '—'}
          hint="Chosen by this proposal. The program does not check it, so compare the mint address"
        />
        <Field
          label="Decimals"
          value={decimals ?? '—'}
          hint={check.text}
          tone={
            check.status === 'match' ? undefined : check.status === 'mismatch' ? 'red' : 'amber'
          }
        />
        <BridgeTokenTarget decimals={null} isNative={isNative} />
        <Field
          label="Daily cap"
          value={formatLimit(dailyCap, capDecimals, symbol, 'No cap')}
          hint={`${dailyCap === null ? '' : `${formatBaseUnits(dailyCap)}. `}Total volume allowed per UTC day; 0 means uncapped`}
        />
        {admin && <AddressWithButtons address={admin} label="Admin" />}
      </DetailBlock>
    </SummaryShell>
  );
};

/** `deregister_token` — removes a token from the registry, stopping all bridging for it. */
export const BridgeDeregisterTokenSummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  connection,
}) => {
  const { localMint, symbol, decimals, registry, loading } = useBridgeToken(
    instruction,
    connection
  );
  const admin = accountByName(instruction, 'admin', 2);

  return (
    <SummaryShell
      icon="🚫"
      title="Deregister Token"
      subtitle={`Stops all bridging for ${symbol ?? 'this token'} and closes its registry entry`}
      tone="red"
    >
      <DetailBlock>
        <ReadNotice what="token registry entry" value={registry} loading={loading} />
        <BridgeTokenTarget
          localMint={localMint}
          symbol={symbol}
          decimals={decimals}
          isNative={registry?.is_native ?? null}
        />
        {registry && (
          <Field
            label="Volume today"
            value={formatTokenUnits(registry.daily_volume, decimals, symbol)}
            hint="Volume already bridged this UTC day"
          />
        )}
        {admin && <AddressWithButtons address={admin} label="Admin" />}
      </DetailBlock>
    </SummaryShell>
  );
};

/**
 * `update_token_registry` — every field is optional, so the summary reports
 * which of them are actually included and how each one changes.
 */
export const BridgeUpdateTokenRegistrySummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  connection,
}) => {
  const { localMint, symbol, decimals, registry, loading } = useBridgeToken(
    instruction,
    connection
  );
  const admin = accountByName(instruction, 'admin', 2);

  const fields = [
    {
      key: 'paused',
      label: 'Bridging',
      hint: 'Pauses this token only; the rest of the bridge keeps running',
      format: (value: unknown) => (value ? 'Paused' : 'Active'),
    },
    {
      key: 'daily_cap',
      label: 'Daily cap',
      hint: 'Total volume allowed per UTC day; 0 means uncapped',
      format: (value: unknown) => formatLimit(value, decimals, symbol, 'No cap'),
    },
    {
      key: 'min_amount',
      label: 'Min per transfer',
      hint: 'Transfers below this are rejected; 0 means no minimum',
      format: (value: unknown) => formatLimit(value, decimals, symbol, 'No minimum'),
    },
    {
      key: 'max_amount',
      label: 'Max per transfer',
      hint: 'Transfers above this are rejected; 0 means no maximum',
      format: (value: unknown) => formatLimit(value, decimals, symbol, 'No maximum'),
    },
  ] as const;

  const included = fields.filter((field) => {
    const value = instruction.args?.[field.key];
    return value !== null && value !== undefined;
  });

  const changed = included.filter(
    (field) => registry && differs(instruction.args?.[field.key], (registry as any)[field.key])
  );

  const pausing = included.some(
    (field) => field.key === 'paused' && instruction.args?.paused === true
  );
  const settings = `${included.length} setting${included.length === 1 ? '' : 's'}`;
  const matchNote = useMatchNote(
    Boolean(registry) && included.length > 0 && changed.length === 0,
    'set the values below'
  );

  const subtitle = loading
    ? 'Comparing against the current registry entry…'
    : !registry || changed.length === 0
      ? (matchNote ?? `Sets ${settings} for ${symbol ?? 'this token'}`)
      : `${changed.length} of ${included.length} included setting${included.length === 1 ? '' : 's'} change for ${symbol ?? 'this token'}`;

  return (
    <SummaryShell
      icon={pausing ? '⏸️' : '⚙️'}
      title="Update Token Registry"
      subtitle={subtitle}
      tone={pausing ? 'red' : 'amber'}
    >
      <DetailBlock>
        <ReadNotice what="token registry entry" value={registry} loading={loading} />
        <BridgeTokenTarget localMint={localMint} symbol={symbol} decimals={decimals} />
      </DetailBlock>

      {included.length > 0 && (
        <DetailBlock>
          {included.map((field) => {
            const submitted = instruction.args?.[field.key];
            const current = registry ? (registry as any)[field.key] : undefined;
            const isChanged = registry && differs(submitted, current);

            return (
              <Field
                key={field.key}
                label={field.label}
                hint={field.hint}
                value={
                  isChanged ? (
                    <ValueChange
                      from={field.format(current)}
                      to={field.format(submitted)}
                      tone={field.key === 'paused' && submitted === true ? 'red' : 'amber'}
                    />
                  ) : (
                    <span className={registry ? 'text-muted-foreground' : ''}>
                      {field.format(submitted)}
                      {registry ? ' (same as now)' : ''}
                    </span>
                  )
                }
              />
            );
          })}
        </DetailBlock>
      )}

      {included.length < fields.length && (
        <div className="text-xs text-muted-foreground">
          {fields.length - included.length} setting
          {fields.length - included.length === 1 ? '' : 's'} not included — left at the current
          value.
        </div>
      )}

      {admin && (
        <DetailBlock>
          <AddressWithButtons address={admin} label="Admin" />
        </DetailBlock>
      )}
    </SummaryShell>
  );
};

/** `set_token_fees` — per-token bridging fees, taken in the token itself. */
export const BridgeSetTokenFeesSummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  connection,
}) => {
  const { localMint, symbol, decimals, registry, loading } = useBridgeToken(
    instruction,
    connection
  );
  const admin = accountByName(instruction, 'admin', 2);

  const flatFee = instruction.args?.flat_fee_amount;
  const bps = instruction.args?.percentage_fee_bps;
  const collector = readPubkeyArg(instruction.args?.fee_collector_ata);
  const currentCollector = registry ? readPubkeyArg(registry.fee_collector_ata) : undefined;

  const flatChanged = registry && differs(flatFee, registry.flat_fee_amount);
  const bpsChanged = registry && differs(bps, registry.percentage_fee_bps);
  const collectorChange = describeCollectorChange(collector, currentCollector);
  const moved = ['changed', 'cleared'].includes(collectorChange.kind);
  const matchNote = useMatchNote(
    collectorChange.kind === 'same' && !flatChanged && !bpsChanged,
    'set these fees and this fee account'
  );
  const charged = `Sets the fees charged in ${symbol ?? 'the token itself'} on every bridge-out`;

  return (
    <SummaryShell
      icon="🧾"
      title="Set Token Fees"
      subtitle={
        matchNote ??
        (collectorChange.kind === 'same'
          ? charged
          : `${collectorChange.text}${flatChanged || bpsChanged || !registry ? ', and sets the fees' : ''}`)
      }
      tone={moved ? 'red' : 'amber'}
    >
      <DetailBlock>
        <ReadNotice what="token registry entry" value={registry} loading={loading} />
        <BridgeTokenTarget localMint={localMint} symbol={symbol} decimals={decimals} />
      </DetailBlock>
      <DetailBlock>
        <div
          className={`text-xs font-semibold ${moved ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground'}`}
        >
          Account that receives the token fees
        </div>
        {collectorChange.kind !== 'same' &&
          !loading &&
          (!currentCollector ? (
            <Field label="Now" value="Not known" tone="amber" />
          ) : isUnsetKey(currentCollector) ? (
            <Field label="Now" value="Not set" />
          ) : (
            <AddressWithButtons address={currentCollector} label="Now" />
          ))}
        {!collector ? (
          <Field label="New" value="Could not be decoded" tone="amber" />
        ) : isUnsetKey(collector) ? (
          <Field
            label="New"
            value="Not set"
            hint="With a token fee above 0, bridging this token out fails until an account is set"
          />
        ) : (
          <AddressWithButtons
            address={collector}
            label={collectorChange.kind === 'same' ? 'Same as now' : 'New'}
          />
        )}
        <div className="text-xs text-muted-foreground">
          The program does not check who owns this account.
        </div>
      </DetailBlock>
      <DetailBlock>
        <Field
          label="Flat fee"
          hint="Charged once per bridge-out, in token units"
          value={
            flatChanged ? (
              <ValueChange
                from={formatTokenUnits(registry.flat_fee_amount, decimals, symbol)}
                to={formatTokenUnits(flatFee, decimals, symbol)}
              />
            ) : (
              formatTokenUnits(flatFee, decimals, symbol)
            )
          }
        />
        <Field
          label="Percentage fee"
          hint="Share of each transfer, in basis points"
          value={
            bpsChanged ? (
              <ValueChange from={formatBps(registry.percentage_fee_bps)} to={formatBps(bps)} />
            ) : (
              formatBps(bps)
            )
          }
        />
        {admin && <AddressWithButtons address={admin} label="Admin" />}
      </DetailBlock>
    </SummaryShell>
  );
};

/**
 * `set_whale_limits` — transfers at or above the threshold are held for a delay
 * before they can be claimed.
 */
export const BridgeSetWhaleLimitsSummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  connection,
}) => {
  const { localMint, symbol, decimals, registry, loading } = useBridgeToken(
    instruction,
    connection
  );
  const admin = accountByName(instruction, 'admin', 2);

  const threshold = instruction.args?.whale_threshold;
  const delay = instruction.args?.whale_delay_seconds;

  const thresholdChanged = registry && differs(threshold, registry.whale_threshold);
  const delayChanged = registry && differs(delay, registry.whale_delay_seconds);
  const disabling = toBigInt(threshold) === BigInt(0);

  return (
    <SummaryShell
      icon="🐋"
      title="Set Whale Limits"
      subtitle={
        disabling
          ? `Removes the delayed-claim requirement for ${symbol ?? 'this token'}`
          : `Large ${symbol ?? 'token'} transfers are held before they can be claimed`
      }
      tone="amber"
    >
      <DetailBlock>
        <ReadNotice what="token registry entry" value={registry} loading={loading} />
        <BridgeTokenTarget localMint={localMint} symbol={symbol} decimals={decimals} />
      </DetailBlock>
      <DetailBlock>
        <Field
          label="Whale threshold"
          hint="Transfers at or above this amount are delayed; 0 disables the delay"
          value={
            thresholdChanged ? (
              <ValueChange
                from={formatLimit(registry.whale_threshold, decimals, symbol, 'Disabled')}
                to={formatLimit(threshold, decimals, symbol, 'Disabled')}
              />
            ) : (
              formatLimit(threshold, decimals, symbol, 'Disabled')
            )
          }
        />
        <Field
          label="Claim delay"
          hint="How long a whale transfer waits before the recipient may claim it"
          value={
            delayChanged ? (
              <ValueChange
                from={formatDuration(registry.whale_delay_seconds)}
                to={formatDuration(delay)}
              />
            ) : (
              formatDuration(delay)
            )
          }
        />
        {admin && <AddressWithButtons address={admin} label="Admin" />}
      </DetailBlock>
    </SummaryShell>
  );
};

/** `initialize_vault` — creates the vault that custodies a native token. */
export const BridgeInitializeVaultSummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  connection,
}) => {
  const { localMint, symbol, decimals, registry, loading } = useBridgeToken(
    instruction,
    connection
  );
  const vaultAccount = accountByName(instruction, 'vault');
  const admin = accountByName(instruction, 'admin');

  return (
    <SummaryShell
      icon="🏦"
      title="Initialize Vault"
      subtitle={`Creates the vault that holds locked ${symbol ?? 'token'} — run once per native token`}
      tone="teal"
    >
      <DetailBlock>
        <ReadNotice what="token registry entry" value={registry} loading={loading} />
        <BridgeTokenTarget
          localMint={localMint}
          symbol={symbol}
          decimals={decimals}
          isNative={registry?.is_native ?? null}
        />
        {vaultAccount && <AddressWithButtons address={vaultAccount} label="Vault" />}
        {admin && <AddressWithButtons address={admin} label="Admin" />}
      </DetailBlock>
    </SummaryShell>
  );
};

/**
 * `set_vault_balance` — root override of the vault's recorded locked total. It
 * moves no tokens, but native payouts may not exceed the recorded total.
 */
export const BridgeSetVaultBalanceSummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  connection,
  priorInstructions,
}) => {
  const { vault, registry, loading } = useBridgeVault(instruction, connection, priorInstructions);
  const vaultAccount = accountByName(instruction, 'vault', 1);
  const admin = accountByName(instruction, 'admin', 2);

  const totalLocked = toBigInt(instruction.args?.total_locked);
  const before = vault ? (vault.totalLocked ?? undefined) : vault;
  const change = describeVaultChange(before, totalLocked, loading);

  const decimals = registry ? registry.decimals : null;
  const symbol = registry ? decodeSymbol(registry.symbol) : null;
  const format = (value: unknown) => formatTokenUnits(value, decimals, symbol);
  const wrongAccount =
    vault?.mint !== undefined &&
    vaultAccount !== getBridgeVaultPda(instruction.programId, vault.mint).toBase58();

  const matchNote = useMatchNote(
    change.kind === 'same',
    `set the recorded total to ${format(totalLocked)}`
  );
  const tone: Tone = wrongAccount || change.kind === 'lowered' ? 'red' : 'amber';

  return (
    <SummaryShell
      icon="🧮"
      title="Set Vault Balance"
      subtitle={
        wrongAccount
          ? 'This account is not the vault of the token it names, so the program would reject it'
          : (matchNote ?? change.text)
      }
      tone={tone}
    >
      <DetailBlock>
        <ReadNotice what="vault account" value={vault} loading={loading} />
        {vault && <ReadNotice what="token registry entry" value={registry} loading={loading} />}
        <BridgeTokenTarget localMint={vault?.mint} symbol={symbol} decimals={decimals} />
        <Field
          label="Recorded total"
          hint={`${totalLocked === null ? '' : `New total: ${formatBaseUnits(totalLocked)}. `}Compare it with the tokens the vault really holds`}
          value={
            change.kind === 'lowered' || change.kind === 'raised' ? (
              <ValueChange
                from={format(before)}
                to={format(totalLocked)}
                tone={change.kind === 'lowered' ? 'red' : 'amber'}
              />
            ) : (
              format(totalLocked)
            )
          }
        />
        {vaultAccount && <AddressWithButtons address={vaultAccount} label="Vault" />}
        {admin && <AddressWithButtons address={admin} label="Admin" />}
      </DetailBlock>
    </SummaryShell>
  );
};

/**
 * `transfer_mint_authority` — hands the wrapped token's mint authority to
 * another key, which is as consequential as it sounds.
 */
export const BridgeTransferMintAuthoritySummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  connection,
}) => {
  const { localMint, symbol, decimals } = useBridgeToken(instruction, connection);
  const newAuthority = accountByName(instruction, 'new_authority');
  const admin = accountByName(instruction, 'admin');

  return (
    <SummaryShell
      icon="⚠️"
      title="Transfer Mint Authority"
      subtitle={`Hands the right to mint ${symbol ?? 'this wrapped token'} to another key`}
      tone="red"
    >
      <DetailBlock>
        <BridgeTokenTarget localMint={localMint} symbol={symbol} decimals={decimals} />
        {newAuthority && <AddressWithButtons address={newAuthority} label="New auth" />}
        <div className="text-xs text-muted-foreground">
          Whoever holds mint authority can create this token at will. Moving it away from the bridge
          breaks bridging for this token unless the new holder mints on the bridge&apos;s behalf.
        </div>
        {admin && <AddressWithButtons address={admin} label="Admin" />}
      </DetailBlock>
    </SummaryShell>
  );
};

/** `migrate_token_registry` — reallocates a registry entry to the current layout. */
export const BridgeMigrateTokenRegistrySummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  connection,
}) => {
  const { localMint, symbol, decimals, registry, loading } = useBridgeToken(
    instruction,
    connection
  );
  const admin = accountByName(instruction, 'admin', 2);

  return (
    <SummaryShell
      icon="📦"
      title="Migrate Token Registry"
      subtitle={`Upgrades the ${symbol ?? 'token'} registry entry to the current account layout`}
      tone="amber"
    >
      <DetailBlock>
        <ReadNotice what="token registry entry" value={registry} loading={loading} />
        <BridgeTokenTarget localMint={localMint} symbol={symbol} decimals={decimals} />
        {registry && (
          <Field
            label="Current entry"
            value={`${decodeSymbol(registry.symbol) ?? 'Unknown'} · ${registry.paused ? 'paused' : 'active'}`}
            hint="Existing settings are preserved; only the account layout changes"
          />
        )}
        {admin && <AddressWithButtons address={admin} label="Admin" />}
      </DetailBlock>
    </SummaryShell>
  );
};

/**
 * `seeds = [b"token_registry", local_mint]`: the registry passed must be the
 * PDA for the mint in the arguments, and the entry must exist.
 */
function checkTokenRegistryAccount(
  preflight: PreflightResult,
  instruction: InstructionSummaryProps['instruction'],
  localMint: string | undefined,
  registry: unknown,
  loading: boolean,
  priorInstructions: InstructionSummaryProps['priorInstructions']
): void {
  const passed = accountByName(instruction, 'token_registry', 1);
  checkPda(
    preflight,
    passed,
    localMint ? getTokenRegistryPda(instruction.programId, localMint).toBase58() : undefined,
    'The token registry account'
  );
  if (loading || registry) return;
  const registeredEarlier = (priorInstructions ?? []).some(
    (prior) =>
      instructionIs(prior, instruction.programId, 'register_token') &&
      accountByName(prior, 'token_registry', 1) === passed
  );
  if (registeredEarlier) {
    preflight.unverified.push(
      'The token is registered by an earlier instruction in this proposal; its entry is not simulated'
    );
  } else if (registry === null) {
    reject(preflight, 'AccountNotInitialized', 'This token is not registered');
  } else {
    preflight.unverified.push(
      'Token registry entry could not be read — it must exist for this instruction to run'
    );
  }
}

/**
 * `set_token_pause` — pauses or resumes one token on this chain. A paused token
 * cannot be bridged out, delivered in, or claimed here; other tokens keep
 * running.
 */
export const BridgeSetTokenPauseSummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  connection,
  priorInstructions,
}) => {
  const {
    localMint,
    symbol,
    decimals,
    registry,
    loading: tokenLoading,
  } = useBridgeToken(instruction, connection);
  const registryAccount = accountByName(instruction, 'token_registry', 1);
  const { facts, loading: factsLoading } = useBridgeFacts(
    instruction,
    connection,
    priorInstructions,
    registryAccount
  );
  const loading = tokenLoading || factsLoading;
  const authority = accountByName(instruction, 'authority', 2);

  const decoded = typeof instruction.args?.paused === 'boolean';
  const pausing = instruction.args?.paused === true;
  // State as earlier instructions in this proposal leave it.
  const currentPaused = registryAccount ? facts.tokenPaused[registryAccount] : undefined;
  const changed = decoded && currentPaused !== undefined && currentPaused !== pausing;
  const name = symbol ?? 'this token';
  const matchNote = useMatchNote(
    !loading && decoded && currentPaused === pausing,
    `${pausing ? 'pause' : 'resume'} bridging of ${name}`
  );

  const preflight = emptyPreflight();
  checkTokenRegistryAccount(
    preflight,
    instruction,
    localMint,
    registry,
    loading,
    priorInstructions
  );
  const roles = resolveRolesSlot(
    preflight,
    facts,
    accountByName(instruction, 'roles', 3),
    instruction.programId,
    getBridgeRolesPda(instruction.programId).toBase58()
  );
  if (!decoded) {
    preflight.unverified.push('Whether this pauses or resumes the token could not be decoded');
  } else {
    // A pauser may pause a token; only operations or root may resume it.
    checkAuthority(
      preflight,
      facts,
      authority,
      pausing ? 'pauser' : 'operations',
      'Unauthorized',
      roles
    );
  }
  const headline = usePreflightHeadline(preflight, loading, {
    subtitle:
      matchNote ??
      (pausing
        ? `Stops bridging ${name} in and out of this chain until it is resumed`
        : `Resumes bridging ${name} in and out of this chain`),
    tone: pausing ? 'red' : 'green',
  });

  return (
    <SummaryShell
      icon={pausing ? '⏸️' : '▶️'}
      title={pausing ? `Pause ${symbol ?? 'Token'}` : `Resume ${symbol ?? 'Token'}`}
      subtitle={headline.subtitle}
      tone={headline.tone}
    >
      <DetailBlock>
        <BridgeTokenTarget localMint={localMint} symbol={symbol} decimals={decimals} />
        <Field
          label="Bridging"
          hint="Covers bridge out, delivery in and claims for this token on this chain"
          value={
            changed ? (
              <ValueChange
                from={currentPaused ? 'Paused' : 'Active'}
                to={pausing ? 'Paused' : 'Active'}
                tone={pausing ? 'red' : 'green'}
              />
            ) : pausing ? (
              'Paused'
            ) : (
              'Active'
            )
          }
        />
        {authority && <AddressWithButtons address={authority} label="Authority" />}
      </DetailBlock>
      <BridgePreflightBlock preflight={preflight} loading={loading} />
    </SummaryShell>
  );
};

/** `set_token_limits` — daily cap and per-transfer bounds for one token. */
export const BridgeSetTokenLimitsSummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  connection,
  priorInstructions,
}) => {
  const {
    localMint,
    symbol,
    decimals,
    registry,
    loading: tokenLoading,
  } = useBridgeToken(instruction, connection);
  const { facts, loading: factsLoading } = useBridgeFacts(
    instruction,
    connection,
    priorInstructions
  );
  const loading = tokenLoading || factsLoading;
  const authority = accountByName(instruction, 'authority', 2);

  const fields = [
    {
      key: 'daily_cap',
      label: 'Daily cap',
      hint: 'Outbound volume allowed per UTC day; 0 means uncapped',
      empty: 'No cap',
    },
    {
      key: 'min_amount',
      label: 'Min per transfer',
      hint: 'Checked against the amount after fees; 0 means no minimum',
      empty: 'No minimum',
    },
    {
      key: 'max_amount',
      label: 'Max per transfer',
      hint: 'Checked against the amount after fees; 0 means no maximum',
      empty: 'No maximum',
    },
  ] as const;

  const changed = fields.filter(
    (field) => registry && differs(instruction.args?.[field.key], (registry as any)[field.key])
  );

  const preflight = emptyPreflight();
  checkTokenRegistryAccount(
    preflight,
    instruction,
    localMint,
    registry,
    loading,
    priorInstructions
  );
  const roles = resolveRolesSlot(
    preflight,
    facts,
    accountByName(instruction, 'roles', 3),
    instruction.programId,
    getBridgeRolesPda(instruction.programId).toBase58()
  );
  checkAuthority(preflight, facts, authority, 'operations', 'Unauthorized', roles);
  checkTokenLimits(preflight, instruction.args?.min_amount, instruction.args?.max_amount);
  const matchNote = useMatchNote(
    Boolean(registry) && changed.length === 0,
    'set all three limits to the values below'
  );
  const headline = usePreflightHeadline(preflight, loading, {
    subtitle:
      !registry || changed.length === 0
        ? (matchNote ?? `Sets the cap and transfer bounds for ${symbol ?? 'this token'}`)
        : `${changed.length} of 3 limits change for ${symbol ?? 'this token'}`,
    tone: 'amber',
  });

  return (
    <SummaryShell
      icon="📏"
      title="Set Token Limits"
      subtitle={loading ? 'Comparing against the current registry entry…' : headline.subtitle}
      tone={headline.tone}
    >
      <DetailBlock>
        <ReadNotice what="token registry entry" value={registry} loading={loading} />
        <BridgeTokenTarget localMint={localMint} symbol={symbol} decimals={decimals} />
      </DetailBlock>
      <DetailBlock>
        {fields.map((field) => {
          const submitted = instruction.args?.[field.key];
          const current = registry ? (registry as any)[field.key] : undefined;
          const format = (value: unknown) => formatLimit(value, decimals, symbol, field.empty);
          const isChanged = registry && differs(submitted, current);
          return (
            <Field
              key={field.key}
              label={field.label}
              hint={field.hint}
              value={
                isChanged ? (
                  <ValueChange from={format(current)} to={format(submitted)} />
                ) : (
                  <span className={registry ? 'text-muted-foreground' : ''}>
                    {format(submitted)}
                    {registry ? ' (same as now)' : ''}
                  </span>
                )
              }
            />
          );
        })}
        {authority && <AddressWithButtons address={authority} label="Authority" />}
      </DetailBlock>
      <BridgePreflightBlock preflight={preflight} loading={loading} />
    </SummaryShell>
  );
};
