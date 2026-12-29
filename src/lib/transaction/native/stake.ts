import { PublicKey } from '@solana/web3.js';
import { UNUSED_ACCOUNT, noArgs } from './decode';
import type { Layout, NativeProgram } from './decode';

/** `StakeAuthorize` in the stake program. */
const ROLES = ['Staker', 'Withdrawer'];

export const STAKE_WITHDRAWER_WARNING =
  'This hands over the stake for good. The new withdrawer can take the funds, and only that key ' +
  'can change the withdrawer again.';

const STAKE_ROLE_WARNING =
  'The role of the new authority could not be read. It may be the withdrawer, which can take the ' +
  'funds.';

function authorityChange(role: number, args: Record<string, any>) {
  const known = ROLES[role];
  return {
    args: { authorizeType: known ?? `Unknown (${role})`, ...args },
    warnings: known ? (role === 1 ? [STAKE_WITHDRAWER_WARNING] : []) : [STAKE_ROLE_WARNING],
    incomplete: !known,
  };
}

/** Largest number of seconds that a JavaScript Date can hold. */
const MAX_DATE_SECONDS = 8_640_000_000_000n;

export function formatUnlockDate(unixTimestamp: bigint): string {
  if (unixTimestamp > MAX_DATE_SECONDS) {
    return `after the year 275,000 (timestamp ${unixTimestamp})`;
  }
  return new Date(Number(unixTimestamp) * 1000)
    .toISOString()
    .replace(/^\+0*/, '')
    .replace('T', ' ')
    .replace('.000Z', ' UTC');
}

/** A field is null when the instruction leaves it as it is. */
interface LockupFields {
  unixTimestamp: bigint | null;
  epoch: bigint | null;
}

function lockupArgs({ unixTimestamp, epoch }: LockupFields) {
  return {
    unlockDate:
      unixTimestamp === null
        ? 'Not changed'
        : unixTimestamp > 0n
          ? formatUnlockDate(unixTimestamp)
          : 'None',
    ...(unixTimestamp === null ? {} : { unixTimestamp: unixTimestamp.toString() }),
    epoch: epoch === null ? 'Not changed' : epoch.toString(),
  };
}

/** Warning for a lockup that keeps the stake locked, or undefined when it sets no lock. */
function lockWarning({ unixTimestamp, epoch }: LockupFields, exception: string) {
  const date = unixTimestamp !== null && unixTimestamp > 0n ? formatUnlockDate(unixTimestamp) : '';
  const untilEpoch = epoch !== null && epoch > 0n ? `epoch ${epoch}` : '';
  if (!date && !untilEpoch) return undefined;
  const until =
    date && untilEpoch ? `${date} or ${untilEpoch}, whichever is later` : date || untilEpoch;
  // A condition that the instruction leaves as it is can end later.
  const isPartial = unixTimestamp === null || epoch === null;
  return `This locks the stake until ${isPartial ? 'at least ' : ''}${until}. ${exception}`;
}

const NEEDS_CUSTODIAN =
  'Until then, nothing can be withdrawn and the lockup cannot be changed without the';

function lockupChange(fields: LockupFields, custodian: string | null | undefined) {
  const warning =
    lockWarning(
      fields,
      custodian
        ? `${NEEDS_CUSTODIAN} custodian: ${custodian}.`
        : `${NEEDS_CUSTODIAN} current lockup custodian.`
    ) ??
    (custodian
      ? `${custodian} becomes the lockup custodian. ` +
        'While the stake is locked, nothing can be withdrawn without this key.'
      : undefined);
  return {
    args: { lockup: { ...lockupArgs(fields), custodian: custodian ?? 'Not changed' } },
    warnings: warning ? [warning] : [],
  };
}

/**
 * By tag. Source: `StakeInstruction` in solana-stake-interface 4.3.0. Account order: the
 * processor in solana-program/stake.
 */
const LAYOUTS: Layout[] = [
  {
    name: 'Initialize',
    accounts: ['Stake Account', 'Rent Sysvar'],
    read: (r) => {
      const authorized = { staker: r.pubkey(), withdrawer: r.pubkey() };
      const fields = { unixTimestamp: r.i64(), epoch: r.u64() };
      const key = r.pubkey();
      const custodian = key === PublicKey.default.toBase58() ? null : key;
      const warning = lockWarning(
        fields,
        custodian
          ? `${NEEDS_CUSTODIAN} custodian: ${custodian}.`
          : 'There is no custodian, so nobody can unlock it earlier.'
      );
      return {
        args: { authorized, lockup: { ...lockupArgs(fields), custodian } },
        warnings: warning ? [warning] : [],
      };
    },
  },
  {
    name: 'Authorize',
    accounts: ['Stake Account', 'Clock Sysvar', 'Stake Or Withdraw Authority'],
    optionalAccounts: ['Lockup Custodian'],
    read: (r) => {
      const newAuthority = r.pubkey();
      return authorityChange(r.u32(), { newAuthority });
    },
  },
  {
    name: 'Delegate Stake',
    accounts: [
      'Stake Account',
      'Vote Account',
      'Clock Sysvar',
      'Stake History Sysvar',
      UNUSED_ACCOUNT,
      'Stake Authority',
    ],
    read: (r, account) => ({
      args: {
        stakeAccount: account('Stake Account'),
        voteAccount: account('Vote Account'),
        note: 'Amount is determined by the stake account balance',
      },
    }),
  },
  {
    name: 'Split',
    accounts: ['Stake Account', 'New Stake Account', 'Stake Authority'],
    read: (r) => ({ args: { lamports: r.u64().toString() } }),
  },
  {
    name: 'Withdraw',
    accounts: [
      'Stake Account',
      'Recipient',
      'Clock Sysvar',
      'Stake History Sysvar',
      'Withdraw Authority',
    ],
    optionalAccounts: ['Lockup Custodian'],
    read: (r) => ({ args: { lamports: r.u64().toString() } }),
  },
  {
    name: 'Deactivate',
    accounts: ['Stake Account', 'Clock Sysvar', 'Stake Authority'],
    read: (r, account) => ({ args: { stakeAccount: account('Stake Account') } }),
  },
  {
    name: 'Set Lockup',
    accounts: ['Stake Account', 'Lockup Or Withdraw Authority'],
    read: (r) =>
      lockupChange(
        { unixTimestamp: r.option(() => r.i64()), epoch: r.option(() => r.u64()) },
        r.option(() => r.pubkey())
      ),
  },
  {
    name: 'Merge',
    accounts: [
      'Destination Stake',
      'Source Stake',
      'Clock Sysvar',
      'Stake History Sysvar',
      'Stake Authority',
    ],
    read: noArgs,
  },
  {
    name: 'Authorize With Seed',
    accounts: ['Stake Account', 'Authority Base', 'Clock Sysvar'],
    optionalAccounts: ['Lockup Custodian'],
    read: (r, account) => {
      const newAuthority = r.pubkey();
      return authorityChange(r.u32(), {
        newAuthority,
        authorityBase: account('Authority Base'),
        authoritySeed: r.string(),
        authorityOwner: r.pubkey(),
      });
    },
  },
  {
    name: 'Initialize Checked',
    accounts: ['Stake Account', 'Rent Sysvar', 'Staker', 'Withdrawer'],
    read: (r, account) => ({
      args: {
        authorized: { staker: account('Staker'), withdrawer: account('Withdrawer') },
        // This instruction always sets an empty lockup.
        lockup: { ...lockupArgs({ unixTimestamp: 0n, epoch: 0n }), custodian: null },
      },
    }),
  },
  {
    name: 'Authorize Checked',
    accounts: ['Stake Account', 'Clock Sysvar', 'Stake Or Withdraw Authority', 'New Authority'],
    optionalAccounts: ['Lockup Custodian'],
    read: (r, account) => authorityChange(r.u32(), { newAuthority: account('New Authority') }),
  },
  {
    name: 'Authorize Checked With Seed',
    accounts: ['Stake Account', 'Authority Base', 'Clock Sysvar', 'New Authority'],
    optionalAccounts: ['Lockup Custodian'],
    read: (r, account) =>
      authorityChange(r.u32(), {
        newAuthority: account('New Authority'),
        authorityBase: account('Authority Base'),
        authoritySeed: r.string(),
        authorityOwner: r.pubkey(),
      }),
  },
  {
    name: 'Set Lockup Checked',
    accounts: ['Stake Account', 'Lockup Or Withdraw Authority'],
    optionalAccounts: ['New Custodian'],
    read: (r, account) =>
      lockupChange(
        { unixTimestamp: r.option(() => r.i64()), epoch: r.option(() => r.u64()) },
        account('New Custodian')
      ),
  },
  { name: 'Get Minimum Delegation', accounts: [], read: noArgs },
  {
    name: 'Deactivate Delinquent',
    accounts: ['Stake Account', 'Delinquent Vote Account', 'Reference Vote Account'],
    read: noArgs,
  },
  { name: 'Redelegate' },
  {
    name: 'Move Stake',
    accounts: ['Source Stake', 'Destination Stake', 'Stake Authority'],
    read: (r) => ({ args: { lamports: r.u64().toString() } }),
  },
  {
    name: 'Move Lamports',
    accounts: ['Source Stake', 'Destination Stake', 'Stake Authority'],
    read: (r) => ({ args: { lamports: r.u64().toString() } }),
  },
];

export const STAKE_PROGRAM: NativeProgram = {
  programId: 'Stake11111111111111111111111111111111111111',
  programName: 'Stake Program',
  unknownName: 'Unknown Stake Instruction',
  layout: (reader) => LAYOUTS[reader.u32()],
  sysvarsOptional: true,
};
