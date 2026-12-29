import {
  SYSVAR_CLOCK_PUBKEY,
  SYSVAR_RECENT_BLOCKHASHES_PUBKEY,
  SYSVAR_RENT_PUBKEY,
  SYSVAR_SLOT_HASHES_PUBKEY,
  SYSVAR_STAKE_HISTORY_PUBKEY,
} from '@solana/web3.js';
import type { PublicKey } from '@solana/web3.js';
import type { DecodedInstruction } from '../simpleDecoder';
import type { InstructionData } from '../instructionTypes';
import { ByteReader } from './reader';

export const UNREADABLE_WARNING =
  'The details of this instruction could not be read. Check the raw data before you approve.';

export const ACCOUNT_ROLES_WARNING =
  'The roles of the accounts could not be confirmed. Check each address before you approve.';

export const MISSING_ACCOUNTS_WARNING =
  'Some accounts that this instruction normally has are missing.';

export function trailingBytesWarning(count: number): string {
  return (
    `The data has ${count} more ${count === 1 ? 'byte' : 'bytes'} than this instruction uses. ` +
    'The details shown do not include them.'
  );
}

export interface NativeAccount {
  pubkey: PublicKey;
  isSigner: boolean;
  isWritable: boolean;
  /** Set when the address could not be read. `pubkey` is then not a real address. */
  unresolved?: string;
}

/** Address of the account that has this role, or undefined when no account has it. */
export type AccountLookup = (role: string) => string | undefined;

interface Details {
  args: Record<string, any>;
  data?: InstructionData;
  warnings?: string[];
  /** Set when only a part of the data could be read. */
  incomplete?: boolean;
}

export interface Layout {
  name: string;
  /** Name that `src/registry.ts` uses, when it is not `name`. */
  registryName?: string;
  /** Roles in the order the program takes them. Left out when they are not known. */
  accounts?: string[];
  /** Roles that can follow `accounts`. */
  optionalAccounts?: string[];
  /** Role of all accounts after those. */
  extraAccounts?: string;
  /** Reads the data after the tag. Left out when the instruction is only named. */
  read?: (reader: ByteReader, account: AccountLookup) => Details;
}

export interface NativeProgram {
  programId: string;
  programName: string;
  unknownName: string;
  /** Reads the tag and finds the layout for it. */
  layout: (reader: ByteReader, data: Buffer) => Layout | undefined;
  /**
   * The stake program takes its accounts with the sysvars or without them. It looks at the
   * place of the first one to tell which order it got.
   */
  sysvarsOptional?: boolean;
}

/** `read` for an instruction that has no data after its tag. */
export const noArgs = (): Details => ({ args: {} });

const UNEXPECTED_ACCOUNT = 'Unexpected Account';
/** The stake program takes an account here, with the sysvars, and does not use it. */
export const UNUSED_ACCOUNT = 'Unused Account';

const SYSVARS: Record<string, string> = {
  'Clock Sysvar': SYSVAR_CLOCK_PUBKEY.toBase58(),
  'Recent Blockhashes Sysvar': SYSVAR_RECENT_BLOCKHASHES_PUBKEY.toBase58(),
  'Rent Sysvar': SYSVAR_RENT_PUBKEY.toBase58(),
  'Slot Hashes Sysvar': SYSVAR_SLOT_HASHES_PUBKEY.toBase58(),
  'Stake History Sysvar': SYSVAR_STAKE_HISTORY_PUBKEY.toBase58(),
};

const isWrongSysvar = (role: string, account: NativeAccount | undefined) =>
  role in SYSVARS &&
  account !== undefined &&
  !account.unresolved &&
  account.pubkey.toBase58() !== SYSVARS[role];

/** Roles the accounts must have, or undefined when that cannot be told. */
function requiredRoles(
  accounts: string[] | undefined,
  accountKeys: NativeAccount[],
  sysvarsOptional = false
): string[] | undefined {
  if (!accounts) return undefined;
  if (sysvarsOptional) {
    const first = accounts.findIndex((role) => role in SYSVARS);
    if (first === -1) return accounts;
    if (accountKeys[first]?.unresolved) return undefined;
    return accountKeys[first] && !isWrongSysvar(accounts[first], accountKeys[first])
      ? accounts
      : accounts.filter((role) => !(role in SYSVARS) && role !== UNUSED_ACCOUNT);
  }
  // The other programs fail when a sysvar is not in its place.
  return accounts.some((role, i) => isWrongSysvar(role, accountKeys[i])) ? undefined : accounts;
}

/**
 * Label for the account at `index`. `roles` are all roles the layout names. Numbers start at 1,
 * like in the accounts table.
 */
export function accountLabel(
  layout: Layout | undefined,
  roles: string[] | undefined,
  index: number
): string {
  if (!layout || !roles) return `Account ${index + 1}`;
  return roles[index] ?? layout.extraAccounts ?? UNEXPECTED_ACCOUNT;
}

function attempt<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

/** Decode an instruction of a native program. Never throws. */
export function decodeNative(
  program: NativeProgram,
  data: Buffer,
  accountKeys: NativeAccount[]
): DecodedInstruction {
  const reader = new ByteReader(data);
  const layout = attempt(() => program.layout(reader, data));
  const addresses = accountKeys.map((key) => key.pubkey.toBase58());

  const required = requiredRoles(layout?.accounts, accountKeys, program.sysvarsOptional);
  const roles = required && [...required, ...(layout?.optionalAccounts ?? [])];
  const details = attempt(() =>
    layout?.read?.(reader, (role) => (roles ? addresses[roles.indexOf(role)] : undefined))
  );

  const warnings = [...(details?.warnings ?? [])];
  if (layout?.accounts && !required) warnings.push(ACCOUNT_ROLES_WARNING);
  if (required && addresses.length < required.length) warnings.push(MISSING_ACCOUNTS_WARNING);
  const isIncomplete = !details || !!details.incomplete;
  if (isIncomplete) warnings.push(UNREADABLE_WARNING);
  else if (reader.remaining > 0) warnings.push(trailingBytesWarning(reader.remaining));

  const name = layout?.name ?? program.unknownName;
  return {
    programId: program.programId,
    programName: program.programName,
    instructionName: layout?.registryName ?? name,
    instructionTitle: name,
    data: details?.data,
    accounts: accountKeys.map((key, i) => {
      const label = accountLabel(layout, roles, i);
      return {
        name: isWrongSysvar(label, key) ? UNEXPECTED_ACCOUNT : label,
        pubkey: addresses[i],
        isSigner: key.isSigner,
        isWritable: key.isWritable,
      };
    }),
    args: Object.fromEntries(
      Object.entries(details?.args ?? {}).filter(([, value]) => value !== undefined)
    ),
    rawData: data.toString('hex'),
    warnings: warnings.length > 0 ? warnings : undefined,
    isPartlyUnread: isIncomplete || reader.remaining > 0,
  };
}
