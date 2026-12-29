/**
 * What earlier instructions in the same proposal do to the state a later
 * delegation instruction meets. A proposal may create a validator record and
 * set its multiplier in one go, so the chain alone is not the "before" state.
 */
import type { DecodedInstruction } from '../transaction/simpleDecoder';
import type { Read } from '../accountState';
import { accountByName, readPubkeyArg } from '../instructions/args';
import { toNumber } from '../utils/anchorValues';

/** The parts of a `ValidatorInfo` that summaries compare. */
export interface ValidatorFacts {
  voteAccount: string | undefined;
  status: unknown;
  stakeMultiplierBps: number | null;
  removalScore: number | null;
  lastStakeChangeEpoch: number | null;
}

/** The decoder reformats IDL names, so compare letters and digits only, lowercased. */
function nameOf(ix: DecodedInstruction): string {
  return ix.instructionName.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
}

/** A new record as `create_validator` and `apply_validator` write it. */
function newRecord(ix: DecodedInstruction, status: unknown): ValidatorFacts | undefined {
  const voteAccount = readPubkeyArg(ix.args?.vote_account);
  if (!voteAccount) return undefined;
  return {
    voteAccount,
    status,
    stakeMultiplierBps: 0,
    removalScore: 0,
    lastStakeChangeEpoch: 0,
  };
}

export function applyPriorValidatorEffects(
  record: Read<ValidatorFacts>,
  prior: DecodedInstruction[] | undefined,
  programId: string,
  validatorPda: string | undefined
): Read<ValidatorFacts> {
  let next = record;
  for (const ix of prior ?? []) {
    if (ix.programId !== programId) continue;
    if (!validatorPda || accountByName(ix, 'validator', 0) !== validatorPda) continue;

    const name = nameOf(ix);
    if (name === 'createvalidator') next = newRecord(ix, ix.args?.status);
    else if (name === 'applyvalidator') next = newRecord(ix, { pending: {} });
    else if (name === 'removevalidator' || name === 'withdrawvalidator') next = null;
    else if (!next) continue;
    else if (name === 'approvevalidator') next = { ...next, status: { approved: {} } };
    else if (name === 'rejectvalidator') next = { ...next, status: { rejected: {} } };
    else if (name === 'updatevalidatorstatus') next = { ...next, status: ix.args?.new_status };
    else if (name === 'updatevalidatormultiplier') {
      next = { ...next, stakeMultiplierBps: toNumber(ix.args?.stake_multiplier_bps) };
    } else if (name === 'updatevalidatorremovalscore') {
      next = { ...next, removalScore: toNumber(ix.args?.removal_score) };
    } else if (name === 'updatestakechangeepoch') {
      next = { ...next, lastStakeChangeEpoch: null };
    }
  }
  return next;
}

const AUTHORITY_ARGS: Record<string, [arg: string, field: string]> = {
  transferauthority: ['new_authority', 'authority'],
  updatebotauthority: ['new_bot_authority', 'bot_authority'],
  updatereviewerauthority: ['new_reviewer_authority', 'reviewer_authority'],
};

/** Applies earlier `update_config` and authority changes; omitted parameters stay as they are. */
export function applyPriorConfigUpdates<T extends object>(
  config: Read<T>,
  prior: DecodedInstruction[] | undefined,
  programId: string
): Read<T> {
  if (!config) return config;
  const next = { ...config } as Record<string, unknown>;
  for (const ix of prior ?? []) {
    if (ix.programId !== programId) continue;
    const name = nameOf(ix);
    if (name === 'updateconfig') {
      const params = (ix.args?.params ?? ix.args ?? {}) as Record<string, unknown>;
      for (const [key, value] of Object.entries(params)) {
        if (value !== null && value !== undefined) next[key] = value;
      }
    } else if (AUTHORITY_ARGS[name]) {
      const [arg, field] = AUTHORITY_ARGS[name];
      next[field] = ix.args?.[arg];
    }
  }
  return next as T;
}
