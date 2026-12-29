import { useMemo } from 'react';
import { Connection } from '@solana/web3.js';
import { DecodedInstruction } from '@/lib/transaction/simpleDecoder';
import { Read } from '@/lib/accountState';
import {
  ClusterInfoAccount,
  DelegationConfigAccount,
  fetchClusterInfo,
  fetchDelegationConfig,
  fetchValidatorInfo,
  getValidatorInfoPda,
} from '@/lib/delegation/accounts';
import {
  ValidatorFacts,
  applyPriorConfigUpdates,
  applyPriorValidatorEffects,
} from '@/lib/delegation/priorEffects';
import { toNumber } from '@/lib/delegation/values';
import { useAccountRead } from '../useAccountRead';
import { accountByName, readPubkeyArg } from '../shared';

/**
 * `DelegationConfig` for the deployment an instruction targets, as earlier
 * instructions in the same proposal leave it.
 */
export function useDelegationConfig(
  instruction: DecodedInstruction,
  connection: Connection,
  priorInstructions?: DecodedInstruction[]
): { config: Read<DelegationConfigAccount>; loading: boolean } {
  const { value, loading } = useAccountRead(`config:${instruction.programId}`, () =>
    fetchDelegationConfig(connection, instruction.programId)
  );
  return {
    config: useMemo(
      () => applyPriorConfigUpdates(value, priorInstructions, instruction.programId),
      [value, priorInstructions, instruction.programId]
    ),
    loading,
  };
}

/** Current on-chain `ClusterInfo` for the deployment an instruction targets. */
export function useDelegationClusterInfo(
  instruction: DecodedInstruction,
  connection: Connection
): { clusterInfo: Read<ClusterInfoAccount>; loading: boolean } {
  const { value, loading } = useAccountRead(`cluster:${instruction.programId}`, () =>
    fetchClusterInfo(connection, instruction.programId)
  );
  return { clusterInfo: value, loading };
}

export interface DelegationValidatorTarget {
  /** PDA holding the program's record for this validator. */
  validatorPda?: string;
  /** Vote account the instruction acts on, once it can be determined. */
  voteAccount?: string;
  /**
   * The record as earlier instructions in the proposal leave it: null when no
   * record exists at that address, undefined when it could not be read.
   */
  record: Read<ValidatorFacts>;
  /** The vote account does not belong to this record address. */
  mismatch: boolean;
  loading: boolean;
}

/**
 * Resolve which validator a delegation instruction targets.
 *
 * Most validator instructions take no arguments — the vote account is only
 * implied by the `validator` PDA — so the current `ValidatorInfo` is fetched to
 * name the validator and to show its state before the change. Anyone may
 * register a record later, so an address without one names no validator.
 */
export function useDelegationValidator(
  instruction: DecodedInstruction,
  connection: Connection,
  priorInstructions?: DecodedInstruction[]
): DelegationValidatorTarget {
  const { programId } = instruction;
  const validatorPda = accountByName(instruction, 'validator', 0);
  const { value: info, loading } = useAccountRead(validatorPda && `validator:${validatorPda}`, () =>
    fetchValidatorInfo(connection, validatorPda!)
  );
  const record = applyPriorValidatorEffects(
    info && {
      voteAccount: info.vote_account.toBase58(),
      status: info.status,
      stakeMultiplierBps: toNumber(info.stake_multiplier_bps),
      removalScore: toNumber(info.removal_score),
      lastStakeChangeEpoch: toNumber(info.last_stake_change_epoch),
    },
    priorInstructions,
    programId,
    validatorPda
  );

  const voteFromArgs = readPubkeyArg(instruction.args?.vote_account);
  const voteFromAccounts = accountByName(instruction, 'vote');
  const voteAccount = voteFromArgs || voteFromAccounts || record?.voteAccount;

  return {
    validatorPda,
    voteAccount,
    record,
    mismatch: isOtherRecord(programId, voteAccount, validatorPda),
    loading,
  };
}

function isOtherRecord(programId: string, voteAccount?: string, validatorPda?: string): boolean {
  if (!voteAccount || !validatorPda) return false;
  try {
    return getValidatorInfoPda(programId, voteAccount).toBase58() !== validatorPda;
  } catch {
    return true;
  }
}
