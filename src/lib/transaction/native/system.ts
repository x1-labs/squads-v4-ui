import { noArgs } from './decode';
import type { Layout, NativeProgram } from './decode';

const SYSTEM_PROGRAM_ID = '11111111111111111111111111111111';
const STAKE_PROGRAM_ID = 'Stake11111111111111111111111111111111111111';

export function ownershipWarning(account: string | undefined, owner: string): string {
  return (
    `This gives ownership of ${account ?? 'an account'} to the program ${owner}. ` +
    'That program can then take its whole balance.'
  );
}

/** Assigning to the System program does nothing: it can only assign accounts it owns. */
const ownershipWarnings = (account: string | undefined, owner: string) =>
  owner === SYSTEM_PROGRAM_ID ? [] : [ownershipWarning(account, owner)];

/** By tag. Source: `SystemInstruction` in solana-system-interface 3.3.0. */
const LAYOUTS: Layout[] = [
  {
    name: 'Create Account',
    accounts: ['Funding Account', 'New Account'],
    read: (r) => ({
      args: { lamports: r.u64().toString(), space: r.u64().toString(), owner: r.pubkey() },
    }),
  },
  {
    name: 'Assign',
    accounts: ['Assigned Account'],
    read: (r, account) => {
      const owner = r.pubkey();
      return { args: { owner }, warnings: ownershipWarnings(account('Assigned Account'), owner) };
    },
  },
  {
    name: 'Transfer',
    accounts: ['From', 'To'],
    read: (r, account) => {
      const lamports = r.u64();
      return {
        args: { lamports: lamports.toString() },
        data: { from: account('From') ?? 'Unknown', to: account('To') ?? 'Unknown', lamports },
      };
    },
  },
  {
    name: 'Create Account With Seed',
    accounts: ['Funding Account', 'Created Account'],
    optionalAccounts: ['Base Account'],
    read: (r) => ({
      args: {
        base: r.pubkey(),
        seed: r.string(),
        lamports: r.u64().toString(),
        space: r.u64().toString(),
        owner: r.pubkey(),
      },
    }),
  },
  {
    name: 'Advance Nonce Account',
    accounts: ['Nonce Account', 'Recent Blockhashes Sysvar', 'Nonce Authority'],
    read: noArgs,
  },
  {
    name: 'Withdraw Nonce Account',
    accounts: [
      'Nonce Account',
      'Recipient',
      'Recent Blockhashes Sysvar',
      'Rent Sysvar',
      'Nonce Authority',
    ],
    read: (r) => ({ args: { lamports: r.u64().toString() } }),
  },
  {
    name: 'Initialize Nonce Account',
    accounts: ['Nonce Account', 'Recent Blockhashes Sysvar', 'Rent Sysvar'],
    read: (r) => ({ args: { authority: r.pubkey() } }),
  },
  {
    name: 'Authorize Nonce Account',
    accounts: ['Nonce Account', 'Nonce Authority'],
    read: (r) => {
      const newAuthority = r.pubkey();
      return {
        args: { newAuthority },
        warnings: [
          `${newAuthority} becomes the authority of this nonce account and can withdraw its balance.`,
        ],
      };
    },
  },
  {
    name: 'Allocate',
    accounts: ['Allocated Account'],
    read: (r, account) => {
      const space = r.u64();
      return {
        args: { space: space.toString() },
        // The System program refuses to transfer from an account that holds data.
        warnings:
          space > 0n
            ? [
                `After this, ${account('Allocated Account') ?? 'the account'} holds data, and the System ` +
                  'program can no longer transfer funds out of it.',
              ]
            : [],
      };
    },
  },
  {
    name: 'Allocate With Seed',
    registryName: 'Allocate',
    accounts: ['Allocated Account', 'Base Account'],
    read: (r, account) => {
      const args = {
        base: r.pubkey(),
        seed: r.string(),
        space: r.u64().toString(),
        owner: r.pubkey(),
      };
      return {
        args,
        // This is how a stake split makes the new stake account.
        warnings:
          args.owner === STAKE_PROGRAM_ID
            ? []
            : ownershipWarnings(account('Allocated Account'), args.owner),
      };
    },
  },
  {
    name: 'Assign With Seed',
    accounts: ['Assigned Account', 'Base Account'],
    read: (r, account) => {
      const args = { base: r.pubkey(), seed: r.string(), owner: r.pubkey() };
      return { args, warnings: ownershipWarnings(account('Assigned Account'), args.owner) };
    },
  },
  {
    name: 'Transfer With Seed',
    accounts: ['From', 'Base Account', 'To'],
    read: (r) => ({
      args: { lamports: r.u64().toString(), fromSeed: r.string(), fromOwner: r.pubkey() },
    }),
  },
  { name: 'Upgrade Nonce Account', accounts: ['Nonce Account'], read: noArgs },
  {
    // Unlike Create Account, this one also takes an account that already has a balance.
    name: 'Create Account Allow Prefund',
    accounts: ['New Account'],
    optionalAccounts: ['Funding Account'],
    read: (r, account) => {
      const args = {
        lamports: r.u64().toString(),
        space: r.u64().toString(),
        owner: r.pubkey(),
      };
      return { args, warnings: ownershipWarnings(account('New Account'), args.owner) };
    },
  },
];

export const SYSTEM_PROGRAM: NativeProgram = {
  programId: SYSTEM_PROGRAM_ID,
  programName: 'System Program',
  unknownName: 'Unknown System Instruction',
  layout: (reader) => LAYOUTS[reader.u32()],
};
