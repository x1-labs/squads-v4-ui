import { Connection, PublicKey } from '@solana/web3.js';
import { DecodedInstruction } from '@/lib/transaction/simpleDecoder';
import {
  BridgeConfigAccount,
  BridgeRolesAccount,
  GuardianSetAccount,
  RecoveryPolicyAccount,
  TokenRegistryAccount,
  fetchBridgeConfig,
  fetchBridgeRoles,
  fetchBridgeVaultAt,
  fetchGuardianSet,
  fetchTokenRegistry,
  fetchTokenRegistryAt,
  IncomingMsgAccount,
  getBridgeConfigPda,
  getBridgeRolesPda,
  getIncomingMsgPda,
  getRecoveryPolicyPda,
  readBridgeAccount,
} from '@/lib/warpBridge/accounts';
import {
  BridgeFacts,
  IncomingFacts,
  RecoveryModeName,
  applyPriorEffects,
  applyPriorIncomingEffects,
  unknownFacts,
} from '@/lib/warpBridge/preflight';
import { enumVariantName, formatCounterparty, toBigInt } from '@/lib/warpBridge/values';
import { decodeSymbol } from '@/lib/warpBridge/values';
import { MintInfo, VaultFacts, readMintInfo, vaultBefore } from '@/lib/warpBridge/tokenChecks';
import { Read } from '@/lib/accountState';
import { useAccountRead } from '../useAccountRead';
import { useProgramAccount } from '../useProgramAccount';
import { accountByName, readPubkeyArg } from '../shared';

/** Current bridge `Config` for the deployment an instruction targets. */
export function useBridgeConfig(
  instruction: DecodedInstruction,
  connection: Connection
): { config: Read<BridgeConfigAccount>; loading: boolean } {
  const { value, loading } = useAccountRead(`bridge-config:${instruction.programId}`, () =>
    fetchBridgeConfig(connection, instruction.programId)
  );
  return { config: value, loading };
}

/** Current delegated `Roles`. */
export function useBridgeRoles(
  instruction: DecodedInstruction,
  connection: Connection
): { roles: Read<BridgeRolesAccount>; loading: boolean } {
  const { value, loading } = useAccountRead(`bridge-roles:${instruction.programId}`, () =>
    fetchBridgeRoles(connection, instruction.programId)
  );
  return { roles: value, loading };
}

/** Current v2 `GuardianSet`. */
export function useGuardianSet(
  instruction: DecodedInstruction,
  connection: Connection
): { guardianSet: Read<GuardianSetAccount>; loading: boolean } {
  const { value, loading } = useAccountRead(`guardian-set:${instruction.programId}`, () =>
    fetchGuardianSet(connection, instruction.programId)
  );
  return { guardianSet: value, loading };
}

/**
 * The `Vault` that `set_vault_balance` writes, found by its account address
 * because the instruction names no mint, plus the registry entry of its token.
 */
export function useBridgeVault(
  instruction: DecodedInstruction,
  connection: Connection,
  priorInstructions?: DecodedInstruction[]
): { vault: Read<VaultFacts>; registry: Read<TokenRegistryAccount>; loading: boolean } {
  const { programId } = instruction;
  const address = accountByName(instruction, 'vault', 1);
  const { value, loading: vaultLoading } = useAccountRead(
    address && `bridge-vault:${address}`,
    () => fetchBridgeVaultAt(connection, address!)
  );
  const vault = vaultBefore(
    value && { mint: value.token_mint.toBase58(), totalLocked: toBigInt(value.total_locked) },
    priorInstructions,
    programId,
    address
  );
  const mint = vault?.mint;
  const { value: registry, loading: registryLoading } = useAccountRead(
    mint && `token-registry:${programId}:${mint}`,
    () => fetchTokenRegistry(connection, programId, mint!)
  );
  return { vault, registry, loading: vaultLoading || registryLoading };
}

/** The mint account of a token being registered, straight from the chain. */
export function useMintInfo(connection: Connection, mint: string | undefined): MintInfo {
  const { data } = useProgramAccount<MintInfo>(
    mint && `bridge-mint:${connection.rpcEndpoint}:${mint}`,
    async () => {
      try {
        const address = new PublicKey(mint!);
        return readMintInfo(address, await connection.getAccountInfo(address));
      } catch (error) {
        console.warn('Failed to read the mint of a bridge token:', error);
        return { state: 'failed' };
      }
    }
  );
  return data ?? { state: mint ? 'loading' : 'failed' };
}

export interface BridgeTokenContext {
  /** The token's registry entry: null when not registered, undefined when not read. */
  registry: Read<TokenRegistryAccount>;
  /** Decimals from the registry, or from the instruction when registering. */
  decimals: number | null;
  /** Symbol from the registry, or from the instruction when registering. */
  symbol: string | null;
  loading: boolean;
}

/**
 * Resolve the token a bridge instruction acts on.
 *
 * The registry entry is the authoritative source for decimals and symbol, so
 * amounts render in real token units instead of raw integers. `register_token`
 * carries both in its arguments because no entry exists yet.
 */
export function useBridgeToken(
  instruction: DecodedInstruction,
  connection: Connection
): BridgeTokenContext & { localMint?: string } {
  const localMint =
    readPubkeyArg(instruction.args?.local_mint) ??
    instruction.accounts?.find((account) => account.name === 'token_mint')?.pubkey;

  const { value: registry, loading } = useAccountRead(
    localMint && `token-registry:${instruction.programId}:${localMint}`,
    () => fetchTokenRegistry(connection, instruction.programId, localMint!)
  );

  // register_token supplies decimals/symbol directly — there is no entry yet.
  const argDecimals =
    typeof instruction.args?.decimals === 'number' ? instruction.args.decimals : null;
  const argSymbol = typeof instruction.args?.symbol === 'string' ? instruction.args.symbol : null;

  return {
    localMint,
    registry,
    decimals: registry ? registry.decimals : argDecimals,
    symbol: registry ? decodeSymbol(registry.symbol) : argSymbol,
    loading,
  };
}

/**
 * Resolve the token for instructions that pass only the `token_registry`
 * account (recovery and delayed-release paths name no mint in their args).
 */
export function useBridgeTokenFromRegistryAccount(
  instruction: DecodedInstruction,
  connection: Connection
): BridgeTokenContext & { localMint?: string } {
  const registryAddress = instruction.accounts?.find(
    (account) => account.name === 'token_registry'
  )?.pubkey;

  const { value: registry, loading } = useAccountRead(
    registryAddress && `token-registry-at:${instruction.programId}:${registryAddress}`,
    () => fetchTokenRegistryAt(connection, registryAddress!)
  );

  return {
    localMint: registry?.local_mint?.toBase58(),
    registry,
    decimals: registry ? registry.decimals : null,
    symbol: registry ? decodeSymbol(registry.symbol) : null,
    loading,
  };
}

/**
 * Chain state for preflight checks, with earlier instructions in the proposal
 * applied. Values that could not be read stay `undefined` so guards report
 * them as unverified.
 */
export function useBridgeFacts(
  instruction: DecodedInstruction,
  connection: Connection,
  priorInstructions: DecodedInstruction[] | undefined,
  registryAddress?: string,
  /** Skip reads a summary does not use (both default to true). */
  needs: { roles?: boolean; recoveryPolicy?: boolean } = {}
): { facts: BridgeFacts; loading: boolean } {
  const programId = instruction.programId;
  const readRoles = needs.roles !== false;
  const readPolicy = needs.recoveryPolicy !== false;
  const { data, loading } = useProgramAccount(
    `bridge-facts:${connection.rpcEndpoint}:${programId}:${registryAddress ?? ''}:${readRoles}:${readPolicy}`,
    async () => {
      const skipped = Promise.resolve({ ok: false as const });
      const [config, roles, policy, registry] = await Promise.all([
        readBridgeAccount<BridgeConfigAccount>(connection, 'Config', getBridgeConfigPda(programId)),
        readRoles
          ? readBridgeAccount<BridgeRolesAccount>(connection, 'Roles', getBridgeRolesPda(programId))
          : skipped,
        readPolicy
          ? readBridgeAccount<RecoveryPolicyAccount>(
              connection,
              'RecoveryPolicy',
              getRecoveryPolicyPda(programId)
            )
          : skipped,
        registryAddress
          ? readBridgeAccount<TokenRegistryAccount>(
              connection,
              'TokenRegistryEntry',
              registryAddress
            )
          : Promise.resolve(null),
      ]);
      const facts = unknownFacts();
      if (config.ok && config.value) {
        facts.admin = config.value.admin.toBase58();
        facts.configPaused = config.value.paused;
        facts.chainId = config.value.chain_id;
        facts.manualReviewEnabled = config.value.manual_review_enabled;
        facts.manualReviewCutoff = toBigInt(config.value.manual_review_cutoff) ?? undefined;
      }
      if (roles.ok) {
        facts.roles = roles.value
          ? {
              operationsAdmin: roles.value.operations_admin?.toBase58() ?? null,
              pauser: roles.value.pauser?.toBase58() ?? null,
            }
          : null;
      }
      if (policy.ok) {
        facts.recoveryMode = policy.value
          ? ((enumVariantName(policy.value.mode) as RecoveryModeName | null) ?? undefined)
          : null;
      }
      if (registryAddress && registry && 'ok' in registry && registry.ok && registry.value) {
        facts.tokenPaused[registryAddress] = registry.value.paused;
      }
      return facts;
    }
  );
  return {
    facts: applyPriorEffects(data ?? unknownFacts(), priorInstructions, programId),
    loading,
  };
}

/**
 * Whether an account is occupied (program-owned or holding data): `false` when
 * absent or only prefunded, `undefined` while loading or when the read failed.
 */
export function useBridgeAccountExists(
  connection: Connection,
  address: string | undefined
): { exists: boolean | undefined; loading: boolean } {
  const { data, loading } = useProgramAccount(
    address && `bridge-exists:${connection.rpcEndpoint}:${address}`,
    () =>
      readBridgeAccount<boolean>(connection, null, address!).then((result) =>
        result.ok ? { exists: result.value === true } : null
      )
  );
  return { exists: data ? data.exists : undefined, loading };
}

/** The `IncomingMsg` for a source sequence: `null` if absent, `undefined` if unread. */
export function useIncomingMsg(
  instruction: DecodedInstruction,
  connection: Connection,
  sourceSeq: unknown,
  priorInstructions?: DecodedInstruction[]
): { incoming: IncomingFacts | null | undefined; loading: boolean } {
  // Read the PDA the program derives, not whatever the proposal passes; the
  // summary checks the passed account against it separately.
  const seq = toBigInt(sourceSeq);
  const address =
    seq !== null ? getIncomingMsgPda(instruction.programId, seq).toBase58() : undefined;
  const { data, loading } = useProgramAccount(
    address && `bridge-incoming:${connection.rpcEndpoint}:${address}`,
    () =>
      readBridgeAccount<IncomingMsgAccount>(connection, 'IncomingMsg', address!).then((result) =>
        result.ok
          ? {
              value: result.value
                ? {
                    processed: result.value.processed,
                    claimed: result.value.claimed,
                    claimableAfter: toBigInt(result.value.claimable_after),
                    sender: formatCounterparty(result.value.sender),
                    tokenMint: result.value.token_mint?.toBase58() ?? null,
                  }
                : null,
            }
          : null
      )
  );
  return {
    incoming: applyPriorIncomingEffects(
      data ? data.value : undefined,
      priorInstructions,
      instruction.programId,
      sourceSeq
    ),
    loading,
  };
}
