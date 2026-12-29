import type { DecodedInstruction } from '../transaction/simpleDecoder';
import { readPubkeyArg } from '../instructions/args';
import { isPublickey } from '../isPublickey';
import { toBigInt } from '../utils/anchorValues';
import type { StakeLockup } from './validatorStakeUtils';

const SYSTEM_PROGRAM_ID = '11111111111111111111111111111111';
const STAKE_PROGRAM_ID = 'Stake11111111111111111111111111111111111111';

/** Instructions that write to a stake account but never move lamports. */
const KEEPS_BALANCE: Record<string, Set<string>> = {
  [SYSTEM_PROGRAM_ID]: new Set(['allocate', 'allocatewithseed', 'assign', 'assignwithseed']),
  [STAKE_PROGRAM_ID]: new Set([
    'initialize',
    'initializechecked',
    'delegatestake',
    'deactivate',
    'authorize',
    'authorizechecked',
    'authorizewithseed',
    'authorizecheckedwithseed',
    'setlockup',
    'setlockupchecked',
  ]),
};

const nameOf = (ix: DecodedInstruction) => ix.instructionName.replace(/[^a-z]/gi, '').toLowerCase();

const writesTo = (ix: DecodedInstruction, address: string) =>
  ix.accounts.some((account) => account.pubkey === address && account.isWritable);

/** Whether an earlier instruction of the proposal can change the account. */
export function changesAccount(address: string, prior: DecodedInstruction[] | undefined): boolean {
  return (prior ?? []).some((ix) => writesTo(ix, address));
}

export interface PriorFunding {
  /** Accounts that pay lamports into the address, each one once. */
  funders: string[];
  /** Total paid in. Null when an instruction changes the balance by an unknown amount. */
  lamports: bigint | null;
}

const PAYS_SECOND_ACCOUNT = new Set(['transfer', 'createaccount', 'createaccountwithseed']);

/** What the earlier instructions of the proposal pay into an address. */
export function priorFunding(
  address: string,
  prior: DecodedInstruction[] | undefined
): PriorFunding {
  const funders = new Set<string>();
  let lamports: bigint | null = 0n;
  for (const ix of prior ?? []) {
    const name = nameOf(ix);
    if (
      ix.programId === SYSTEM_PROGRAM_ID &&
      PAYS_SECOND_ACCOUNT.has(name) &&
      ix.accounts[1]?.pubkey === address
    ) {
      funders.add(ix.accounts[0].pubkey);
      const paid = toBigInt(ix.args?.lamports);
      lamports = lamports === null || paid === null ? null : lamports + paid;
    } else if (writesTo(ix, address) && !KEEPS_BALANCE[ix.programId]?.has(name)) {
      lamports = null;
    }
  }
  return { funders: [...funders], lamports };
}

export type DelegatedBalance =
  | { known: true; lamports: bigint }
  /** `changed`: an earlier instruction changes the balance by an amount that is not known. */
  | { known: false; reason: 'unread' | 'missing' | 'changed' };

/**
 * Balance of a stake account when the proposal delegates it. `live` is null when
 * the account does not exist and undefined when the read failed. `final` is true
 * when the proposal can no longer execute, so its payment is not still to come.
 */
export function delegatedBalance(
  live: bigint | null | undefined,
  { lamports: paid }: PriorFunding,
  final: boolean
): DelegatedBalance {
  if (paid === null) return { known: false, reason: 'changed' };
  if (final && paid > 0n) return { known: true, lamports: paid };
  if (live === undefined) return { known: false, reason: 'unread' };
  if (live === null && paid === 0n) return { known: false, reason: 'missing' };
  return { known: true, lamports: (live ?? 0n) + paid };
}

export interface LockupArgs {
  unixTimestamp: bigint;
  epoch: bigint;
  /** Null when no key can unlock the stake early. */
  custodian: string | null;
}

export interface InitializeStake {
  stakeAccount?: string;
  staker?: string;
  withdrawer?: string;
  /** Accounts that pay for the stake account earlier in the proposal. */
  funders: string[];
  /** Whether the withdrawer is the only funder. Null when that cannot be told. */
  withdrawerFunds: boolean | null;
  /** Null when no lockup is set. Undefined when the arguments could not be read. */
  lockup: LockupArgs | null | undefined;
}

export function readInitializeStake(
  instruction: DecodedInstruction,
  prior: DecodedInstruction[] | undefined
): InitializeStake {
  const { authorized, lockup } = instruction.args ?? {};
  const stakeAccount = instruction.accounts?.[0]?.pubkey;
  const withdrawer = readPubkeyArg(authorized?.withdrawer);
  const { funders } = priorFunding(stakeAccount ?? '', prior);
  return {
    stakeAccount,
    staker: readPubkeyArg(authorized?.staker),
    withdrawer,
    funders,
    withdrawerFunds:
      withdrawer && funders.length > 0 ? funders.every((funder) => funder === withdrawer) : null,
    lockup: readLockup(lockup),
  };
}

function readLockup(lockup: any): LockupArgs | null | undefined {
  const unixTimestamp = toBigInt(lockup?.unixTimestamp);
  const epoch = toBigInt(lockup?.epoch);
  if (unixTimestamp === null || epoch === null) return undefined;
  // Without a time and an epoch, the custodian has no power over the stake.
  if (unixTimestamp <= 0n && epoch === 0n) return null;
  // The decoder can also give a text such as "None" here.
  const custodian = readPubkeyArg(lockup.custodian);
  return {
    unixTimestamp,
    epoch,
    custodian: custodian && isPublickey(custodian) ? custodian : null,
  };
}

const LAST_SECOND_OF_9999 = 253_402_300_799n;

/** A lockup time in UTC. Any i64 is valid on chain, also one that no Date can hold. */
export function formatLockupTime(unixTimestamp: bigint): string {
  if (unixTimestamp > LAST_SECOND_OF_9999) {
    return `after the year 9999 (unix time ${unixTimestamp})`;
  }
  const iso = new Date(Number(unixTimestamp) * 1000).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

/** When a lockup ends. Both parts must pass when both are set. */
export function describeLockup({ unixTimestamp, epoch }: LockupArgs | StakeLockup): string {
  const parts: string[] = [];
  if (unixTimestamp > 0n) parts.push(formatLockupTime(BigInt(unixTimestamp)));
  if (epoch > 0n) parts.push(`epoch ${epoch}`);
  return parts.join(' and ');
}
