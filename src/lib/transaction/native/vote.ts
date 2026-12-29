import type { AccountLookup, Layout, NativeProgram } from './decode';

/** `VoteAuthorize` in the vote program: 0 is the voter, 1 is the withdrawer. */
const ROLES = ['Voter', 'Withdrawer'];

export const VOTE_WITHDRAWER_WARNING =
  'This hands over the vote account for good. The new withdrawer controls its balance, commission ' +
  'and identity, and only that key can change the withdrawer again.';

export const VOTE_ROLE_WARNING =
  'The role of the new authority could not be read. It may be the withdrawer, which controls the ' +
  'whole vote account.';

function authorityChange(role: number, args: Record<string, any>) {
  const known = ROLES[role];
  return {
    args: { authorityType: known ?? `Unknown (${role})`, ...args },
    warnings: known ? (role === 1 ? [VOTE_WITHDRAWER_WARNING] : []) : [VOTE_ROLE_WARNING],
    incomplete: !known,
  };
}

const seedAccounts = (account: AccountLookup) => ({
  voteAccount: account('Vote Account'),
  authorityBase: account('Authority Base'),
});

const VOTE_ACCOUNTS = ['Vote Account', 'Slot Hashes Sysvar', 'Clock Sysvar', 'Vote Authority'];
const VOTE_STATE_ACCOUNTS = ['Vote Account', 'Vote Authority'];

/** By tag. Source: `VoteInstruction` in solana-vote-interface 6.0.2. */
const LAYOUTS: Layout[] = [
  {
    name: 'Initialize Account',
    accounts: ['Vote Account', 'Rent Sysvar', 'Clock Sysvar', 'Node Account'],
    read: (r, account) => ({
      args: {
        voteAccount: account('Vote Account'),
        nodeAccount: r.pubkey(),
        authorizedVoter: r.pubkey(),
        authorizedWithdrawer: r.pubkey(),
        commission: r.u8(),
      },
    }),
  },
  {
    name: 'Authorize',
    registryName: 'authorize',
    accounts: ['Vote Account', 'Clock Sysvar', 'Vote Or Withdraw Authority'],
    read: (r, account) => {
      const newAuthority = r.pubkey();
      return authorityChange(r.u32(), {
        newAuthority,
        voteAccount: account('Vote Account'),
        authority: account('Vote Or Withdraw Authority'),
      });
    },
  },
  { name: 'Vote', accounts: VOTE_ACCOUNTS },
  {
    name: 'Withdraw',
    registryName: 'withdraw',
    accounts: ['Vote Account', 'Destination', 'Withdraw Authority'],
    read: (r, account) => ({
      args: {
        lamports: r.u64().toString(),
        voteAccount: account('Vote Account'),
        destination: account('Destination'),
        withdrawAuthority: account('Withdraw Authority'),
      },
    }),
  },
  {
    name: 'Update Validator Identity',
    accounts: ['Vote Account', 'New Validator Identity', 'Withdraw Authority'],
    read: (r, account) => ({
      args: {
        voteAccount: account('Vote Account'),
        newIdentity: account('New Validator Identity'),
      },
    }),
  },
  {
    name: 'Update Commission',
    registryName: 'updateCommission',
    accounts: ['Vote Account', 'Withdraw Authority'],
    read: (r, account) => ({
      args: {
        commission: r.u8(),
        voteAccount: account('Vote Account'),
        withdrawAuthority: account('Withdraw Authority'),
      },
    }),
  },
  { name: 'Vote Switch', accounts: VOTE_ACCOUNTS },
  {
    name: 'Authorize Checked',
    accounts: ['Vote Account', 'Clock Sysvar', 'Vote Or Withdraw Authority', 'New Authority'],
    read: (r, account) =>
      authorityChange(r.u32(), {
        newAuthority: account('New Authority'),
        voteAccount: account('Vote Account'),
        authority: account('Vote Or Withdraw Authority'),
      }),
  },
  { name: 'Update Vote State', accounts: VOTE_STATE_ACCOUNTS },
  { name: 'Update Vote State Switch', accounts: VOTE_STATE_ACCOUNTS },
  {
    name: 'Authorize With Seed',
    accounts: ['Vote Account', 'Clock Sysvar', 'Authority Base'],
    read: (r, account) => {
      const role = r.u32();
      // An unknown role can have data of its own, so what follows cannot be located.
      if (!ROLES[role]) return authorityChange(role, seedAccounts(account));
      return authorityChange(role, {
        ...seedAccounts(account),
        authorityOwner: r.pubkey(),
        authoritySeed: r.string(),
        newAuthority: r.pubkey(),
      });
    },
  },
  {
    name: 'Authorize Checked With Seed',
    accounts: ['Vote Account', 'Clock Sysvar', 'Authority Base', 'New Authority'],
    read: (r, account) => {
      const role = r.u32();
      const args = { newAuthority: account('New Authority'), ...seedAccounts(account) };
      if (!ROLES[role]) return authorityChange(role, args);
      return authorityChange(role, {
        ...args,
        authorityOwner: r.pubkey(),
        authoritySeed: r.string(),
      });
    },
  },
  { name: 'Compact Update Vote State', accounts: VOTE_STATE_ACCOUNTS },
  { name: 'Compact Update Vote State Switch', accounts: VOTE_STATE_ACCOUNTS },
  { name: 'Tower Sync', accounts: VOTE_STATE_ACCOUNTS },
  { name: 'Tower Sync Switch', accounts: VOTE_STATE_ACCOUNTS },
  {
    name: 'Initialize Account V2',
    accounts: [
      'Vote Account',
      'Node Account',
      'Inflation Rewards Collector',
      'Block Revenue Collector',
    ],
  },
  {
    name: 'Update Commission Collector',
    accounts: ['Vote Account', 'New Collector', 'Withdraw Authority'],
  },
  { name: 'Update Commission Bps', accounts: ['Vote Account', 'Withdraw Authority'] },
  { name: 'Deposit Delegator Rewards', accounts: ['Vote Account', 'Source'] },
];

export const VOTE_PROGRAM: NativeProgram = {
  programId: 'Vote111111111111111111111111111111111111111',
  programName: 'Vote Program',
  unknownName: 'Unknown Vote Instruction',
  layout: (reader) => LAYOUTS[reader.u32()],
};
