import { PublicKey } from '@solana/web3.js';
import { accountLabel, noArgs } from './decode';
import type { AccountLookup, Layout, NativeProgram } from './decode';
import type { ByteReader } from './reader';

/** Multisig signers, or accounts for a transfer hook. */
const ADDITIONAL = 'Additional Account';

/** `AuthorityType`. The first token program has only the first four. */
const AUTHORITY_TYPES = [
  'MintTokens',
  'FreezeAccount',
  'AccountOwner',
  'CloseAccount',
  'TransferFeeConfig',
  'WithheldWithdraw',
  'CloseMint',
  'InterestRate',
  'PermanentDelegate',
  'ConfidentialTransferMint',
  'TransferHookProgramId',
  'ConfidentialTransferFeeConfig',
  'MetadataPointer',
  'GroupPointer',
  'GroupMemberPointer',
  'ScaledUiAmount',
  'Pause',
  'PermissionedBurn',
];

/** A key at the end of the data that can be absent. @solana/spl-token pads it with zeros then. */
function lastOptionalKey(r: ByteReader): string | null {
  const key = r.option(() => r.pubkey());
  if (key === null) r.skipZeroPadding(32);
  return key;
}

/** A key that is all zeros when it is not set. */
function keyOrNone(r: ByteReader): string {
  const key = r.pubkey();
  return key === PublicKey.default.toBase58() ? 'None' : key;
}

const readAmount = (r: ByteReader) => ({ args: { amount: r.u64().toString() } });
const readAmountDecimals = (r: ByteReader) => ({
  args: { amount: r.u64().toString(), decimals: r.u8() },
});
const readOwner = (r: ByteReader) => ({ args: { owner: r.pubkey() } });
const readSigners = (r: ByteReader) => ({ args: { m: r.u8() } });
const readMint = (r: ByteReader) => ({
  args: { decimals: r.u8(), mintAuthority: r.pubkey(), freezeAuthority: lastOptionalKey(r) },
});
const readSetAuthority = (types: string[]) => (r: ByteReader) => {
  const type = r.u8();
  return {
    args: {
      authorityType: types[type] ?? `Unknown (${type})`,
      newAuthority: lastOptionalKey(r),
    },
    incomplete: !types[type],
  };
};
const transferData = (account: AccountLookup, amount: bigint, decimals: number) => ({
  mint: account('Mint') ?? 'Unknown',
  fromTokenAccount: account('Source') ?? 'Unknown',
  toTokenAccount: account('Destination') ?? 'Unknown',
  authority: account('Authority') ?? 'Unknown',
  amount,
  decimals,
});

/** Tags 0 to 24, the same in both programs. Source: `TokenInstruction` in spl-token-interface 3.0.0. */
const baseLayouts = (authorityTypes: string[]): Layout[] => [
  { name: 'Initialize Mint', accounts: ['Mint', 'Rent Sysvar'], read: readMint },
  {
    name: 'Initialize Account',
    accounts: ['Account', 'Mint', 'Owner', 'Rent Sysvar'],
    read: noArgs,
  },
  {
    name: 'Initialize Multisig',
    accounts: ['Multisig', 'Rent Sysvar'],
    extraAccounts: 'Multisig Member',
    read: readSigners,
  },
  {
    name: 'Transfer',
    accounts: ['Source', 'Destination', 'Authority'],
    extraAccounts: ADDITIONAL,
    read: (r, account) => {
      const amount = r.u64();
      // This instruction has no mint and no decimals.
      const { mint: _mint, ...data } = transferData(account, amount, 0);
      return { args: { amount: amount.toString() }, data };
    },
  },
  {
    name: 'Approve',
    accounts: ['Source', 'Delegate', 'Owner'],
    extraAccounts: ADDITIONAL,
    read: readAmount,
  },
  { name: 'Revoke', accounts: ['Source', 'Owner'], extraAccounts: ADDITIONAL, read: noArgs },
  {
    name: 'Set Authority',
    accounts: ['Account', 'Current Authority'],
    extraAccounts: ADDITIONAL,
    read: readSetAuthority(authorityTypes),
  },
  {
    name: 'Mint To',
    accounts: ['Mint', 'Destination', 'Authority'],
    extraAccounts: ADDITIONAL,
    read: readAmount,
  },
  {
    name: 'Burn',
    accounts: ['Account', 'Mint', 'Authority'],
    extraAccounts: ADDITIONAL,
    read: readAmount,
  },
  {
    name: 'Close Account',
    accounts: ['Account', 'Destination', 'Owner'],
    extraAccounts: ADDITIONAL,
    read: noArgs,
  },
  {
    name: 'Freeze Account',
    accounts: ['Account', 'Mint', 'Freeze Authority'],
    extraAccounts: ADDITIONAL,
    read: noArgs,
  },
  {
    name: 'Thaw Account',
    accounts: ['Account', 'Mint', 'Freeze Authority'],
    extraAccounts: ADDITIONAL,
    read: noArgs,
  },
  {
    name: 'Transfer Checked',
    accounts: ['Source', 'Mint', 'Destination', 'Authority'],
    extraAccounts: ADDITIONAL,
    read: (r, account) => {
      const amount = r.u64();
      const decimals = r.u8();
      return {
        args: { amount: amount.toString(), decimals },
        data: transferData(account, amount, decimals),
      };
    },
  },
  {
    name: 'Approve Checked',
    accounts: ['Source', 'Mint', 'Delegate', 'Owner'],
    extraAccounts: ADDITIONAL,
    read: readAmountDecimals,
  },
  {
    name: 'Mint To Checked',
    accounts: ['Mint', 'Destination', 'Authority'],
    extraAccounts: ADDITIONAL,
    read: readAmountDecimals,
  },
  {
    name: 'Burn Checked',
    accounts: ['Account', 'Mint', 'Authority'],
    extraAccounts: ADDITIONAL,
    read: readAmountDecimals,
  },
  { name: 'Initialize Account 2', accounts: ['Account', 'Mint', 'Rent Sysvar'], read: readOwner },
  { name: 'Sync Native', accounts: ['Account'], read: noArgs },
  { name: 'Initialize Account 3', accounts: ['Account', 'Mint'], read: readOwner },
  {
    name: 'Initialize Multisig 2',
    accounts: ['Multisig'],
    extraAccounts: 'Multisig Member',
    read: readSigners,
  },
  { name: 'Initialize Mint 2', accounts: ['Mint'], read: readMint },
  { name: 'Get Account Data Size', accounts: ['Mint'] },
  { name: 'Initialize Immutable Owner', accounts: ['Account'], read: noArgs },
  { name: 'Amount To UI Amount', accounts: ['Mint'], read: readAmount },
  { name: 'UI Amount To Amount', accounts: ['Mint'] },
];

const TOKEN_LAYOUTS = baseLayouts(AUTHORITY_TYPES.slice(0, 4));
const TOKEN_2022_LAYOUTS = baseLayouts(AUTHORITY_TYPES);

const LAMPORT_ACCOUNTS = ['Source', 'Destination', 'Authority'];

/** Later tags that both programs have. */
const SHARED_LAYOUTS: Record<number, Layout> = {
  38: {
    name: 'Withdraw Excess Lamports',
    accounts: LAMPORT_ACCOUNTS,
    extraAccounts: ADDITIONAL,
    read: noArgs,
  },
  45: {
    name: 'Unwrap Lamports',
    accounts: LAMPORT_ACCOUNTS,
    extraAccounts: ADDITIONAL,
    read: (r) => ({
      args: { lamports: r.option(() => r.u64())?.toString() ?? 'The whole balance' },
    }),
  },
  255: { name: 'Batch' },
};

const setting = (name: string, accounts: string[]): Layout => ({
  name,
  accounts,
  extraAccounts: ADDITIONAL,
  read: noArgs,
});

/**
 * Extensions whose first byte after the tag selects the instruction. A name alone means that its
 * arguments are not decoded. Source: spl-token-2022-interface 3.1.1.
 */
const EXTENSIONS: Record<number, { name: string; instructions: (Layout | string)[] }> = {
  26: {
    name: 'Transfer Fee',
    instructions: [
      {
        name: 'Initialize Transfer Fee Config',
        accounts: ['Mint'],
        read: (r) => ({
          args: {
            transferFeeConfigAuthority: r.option(() => r.pubkey()) ?? 'None',
            withdrawWithheldAuthority: r.option(() => r.pubkey()) ?? 'None',
            transferFeeBasisPoints: r.u16(),
            maximumFee: r.u64().toString(),
          },
        }),
      },
      {
        name: 'Transfer Checked With Fee',
        accounts: ['Source', 'Mint', 'Destination', 'Authority'],
        extraAccounts: ADDITIONAL,
        read: (r, account) => {
          const amount = r.u64();
          const decimals = r.u8();
          return {
            args: { amount: amount.toString(), decimals, fee: r.u64().toString() },
            data: transferData(account, amount, decimals),
          };
        },
      },
      setting('Withdraw Withheld Tokens From Mint', [
        'Mint',
        'Fee Receiver',
        'Withdraw Withheld Authority',
      ]),
      {
        name: 'Withdraw Withheld Tokens From Accounts',
        accounts: ['Mint', 'Fee Receiver', 'Withdraw Withheld Authority'],
        extraAccounts: ADDITIONAL,
        read: (r) => ({ args: { numTokenAccounts: r.u8() } }),
      },
      {
        name: 'Harvest Withheld Tokens To Mint',
        accounts: ['Mint'],
        extraAccounts: 'Source Account',
        read: noArgs,
      },
      {
        name: 'Set Transfer Fee',
        accounts: ['Mint', 'Transfer Fee Authority'],
        extraAccounts: ADDITIONAL,
        read: (r) => ({
          args: { transferFeeBasisPoints: r.u16(), maximumFee: r.u64().toString() },
        }),
      },
    ],
  },
  27: {
    name: 'Confidential Transfer',
    instructions: [
      'Initialize Confidential Transfer Mint',
      'Update Confidential Transfer Mint',
      'Configure Confidential Transfer Account',
      'Approve Confidential Transfer Account',
      'Empty Confidential Transfer Account',
      'Confidential Deposit',
      'Confidential Withdraw',
      'Confidential Transfer',
      'Apply Pending Confidential Balance',
      'Enable Confidential Credits',
      'Disable Confidential Credits',
      'Enable Non-Confidential Credits',
      'Disable Non-Confidential Credits',
      'Confidential Transfer With Fee',
      'Configure Confidential Transfer Account With Registry',
    ],
  },
  28: {
    name: 'Default Account State',
    instructions: ['Initialize Default Account State', 'Update Default Account State'],
  },
  30: {
    name: 'Memo Transfer',
    instructions: [
      setting('Enable Required Memo Transfers', ['Account', 'Owner']),
      setting('Disable Required Memo Transfers', ['Account', 'Owner']),
    ],
  },
  33: {
    name: 'Interest Bearing Mint',
    instructions: ['Initialize Interest Bearing Mint', 'Update Interest Rate'],
  },
  34: {
    name: 'CPI Guard',
    instructions: [
      setting('Enable CPI Guard', ['Account', 'Owner']),
      setting('Disable CPI Guard', ['Account', 'Owner']),
    ],
  },
  36: {
    name: 'Transfer Hook',
    instructions: [
      {
        name: 'Initialize Transfer Hook',
        accounts: ['Mint'],
        read: (r) => ({
          args: { authority: keyOrNone(r), transferHookProgramId: keyOrNone(r) },
        }),
      },
      {
        name: 'Update Transfer Hook',
        accounts: ['Mint', 'Transfer Hook Authority'],
        extraAccounts: ADDITIONAL,
        read: (r) => ({ args: { transferHookProgramId: keyOrNone(r) } }),
      },
    ],
  },
  37: {
    name: 'Confidential Transfer Fee',
    instructions: [
      'Initialize Confidential Transfer Fee Config',
      'Withdraw Confidential Withheld Tokens From Mint',
      'Withdraw Confidential Withheld Tokens From Accounts',
      'Harvest Confidential Withheld Tokens To Mint',
      'Enable Confidential Harvest To Mint',
      'Disable Confidential Harvest To Mint',
    ],
  },
  39: {
    name: 'Metadata Pointer',
    instructions: ['Initialize Metadata Pointer', 'Update Metadata Pointer'],
  },
  40: {
    name: 'Group Pointer',
    instructions: ['Initialize Group Pointer', 'Update Group Pointer'],
  },
  41: {
    name: 'Group Member Pointer',
    instructions: ['Initialize Group Member Pointer', 'Update Group Member Pointer'],
  },
  42: {
    name: 'Confidential Mint Burn',
    instructions: [
      'Initialize Confidential Mint Burn',
      'Rotate Confidential Supply Key',
      'Update Confidential Supply',
      'Confidential Mint',
      'Confidential Burn',
      'Apply Pending Confidential Burn',
    ],
  },
  43: {
    name: 'Scaled UI Amount',
    instructions: ['Initialize Scaled UI Amount', 'Update UI Amount Multiplier'],
  },
  44: {
    name: 'Pausable',
    instructions: [
      'Initialize Pausable Mint',
      setting('Pause Mint', ['Mint', 'Pause Authority']),
      setting('Resume Mint', ['Mint', 'Pause Authority']),
    ],
  },
  46: {
    name: 'Permissioned Burn',
    instructions: [
      'Initialize Permissioned Burn',
      'Permissioned Burn',
      'Permissioned Burn Checked',
      'Permissioned Confidential Burn',
    ],
  },
};

/** Other tags that only Token-2022 has. */
const TOKEN_2022_ONLY: Record<number, Layout> = {
  25: {
    name: 'Initialize Mint Close Authority',
    accounts: ['Mint'],
    read: (r) => ({ args: { closeAuthority: lastOptionalKey(r) ?? 'None' } }),
  },
  29: { name: 'Reallocate', accounts: ['Account', 'Payer', 'System Program', 'Owner'] },
  31: {
    name: 'Create Native Mint',
    accounts: ['Payer', 'Native Mint', 'System Program'],
    read: noArgs,
  },
  32: { name: 'Initialize Non-Transferable Mint', accounts: ['Mint'], read: noArgs },
  35: {
    name: 'Initialize Permanent Delegate',
    accounts: ['Mint'],
    read: (r) => ({ args: { delegate: r.pubkey() } }),
  },
};

/**
 * Token-2022 also runs the metadata and group interfaces. Their tag is the first 8 bytes of a
 * SHA-256 hash. Source: spl-token-metadata-interface 1.0.0 and spl-token-group-interface 0.7.2.
 */
const INTERFACE_NAMES: Record<string, string> = {
  d2e11ea258b84d8d: 'Initialize Token Metadata',
  dde9312db5cadcc8: 'Update Token Metadata Field',
  ea122038598d25b5: 'Remove Token Metadata Key',
  d7e4a6e45464567b: 'Update Token Metadata Authority',
  faa6b4fa0d0cb846: 'Emit Token Metadata',
  '79716c2736330004': 'Initialize Token Group',
  '6c25ab8ff81e126e': 'Update Token Group Max Size',
  a1695801edddd8cb: 'Update Token Group Authority',
  '9820deb0dfed7486': 'Initialize Token Group Member',
};

function token2022Layout(reader: ByteReader, data: Buffer): Layout | undefined {
  const tag = reader.u8();
  const layout = TOKEN_2022_LAYOUTS[tag] ?? TOKEN_2022_ONLY[tag] ?? SHARED_LAYOUTS[tag];
  if (layout) return layout;
  const extension = EXTENSIONS[tag];
  if (extension) {
    const found = extension.instructions[reader.u8()] ?? `Unknown ${extension.name} Instruction`;
    return typeof found === 'string' ? { name: found } : found;
  }
  const name = INTERFACE_NAMES[data.slice(0, 8).toString('hex')];
  return name ? { name } : undefined;
}

export const TOKEN_PROGRAM: NativeProgram = {
  programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  programName: 'Token Program',
  unknownName: 'Unknown Token Instruction',
  layout: (reader) => {
    const tag = reader.u8();
    return TOKEN_LAYOUTS[tag] ?? SHARED_LAYOUTS[tag];
  },
};

export const TOKEN_2022_PROGRAM: NativeProgram = {
  programId: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
  programName: 'Token-2022 Program',
  unknownName: 'Unknown Token Instruction',
  layout: token2022Layout,
};

/** Label for an account of tags 0 to 24, for the accounts that the token IDL does not name. */
export function tokenAccountName(tag: number, index: number): string {
  const layout = TOKEN_LAYOUTS[tag];
  return accountLabel(layout, layout?.accounts, index);
}
