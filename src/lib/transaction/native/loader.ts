import { noArgs } from './decode';
import type { Layout, NativeProgram } from './decode';

/** By tag. Source: `UpgradeableLoaderInstruction` in solana-loader-v3-interface 7.0.0. */
const LAYOUTS: Layout[] = [
  {
    name: 'Initialize Buffer',
    accounts: ['Buffer'],
    optionalAccounts: ['Authority'],
    read: noArgs,
  },
  {
    name: 'Write',
    accounts: ['Buffer', 'Authority'],
    read: (r) => ({ args: { offset: r.u32(), dataLength: r.vec().length } }),
  },
  {
    name: 'Deploy Program',
    accounts: [
      'Payer',
      'Program Data',
      'Program',
      'Buffer',
      'Rent Sysvar',
      'Clock Sysvar',
      'System Program',
      'Authority',
    ],
    read: (r) => ({ args: { maxDataLen: r.u64().toString() } }),
  },
  {
    name: 'Upgrade',
    accounts: [
      'Program Data',
      'Program',
      'Buffer',
      'Spill Address',
      'Rent Sysvar',
      'Clock Sysvar',
      'Authority',
    ],
    read: (r, account) => ({
      args: {},
      data: {
        programData: account('Program Data') ?? 'Unknown',
        program: account('Program') ?? 'Unknown',
        buffer: account('Buffer') ?? 'Unknown',
        spillAddress: account('Spill Address') ?? 'Unknown',
        authority: account('Authority') ?? 'Unknown',
      },
    }),
  },
  {
    name: 'Set Authority',
    accounts: ['Account', 'Current Authority'],
    optionalAccounts: ['New Authority'],
    read: (r, account) => {
      const newAuthority = account('New Authority');
      return {
        args: { newAuthority: newAuthority ?? 'None' },
        warnings: newAuthority
          ? []
          : [
              'No new authority is given. A program without an authority can never be upgraded again.',
            ],
      };
    },
  },
  {
    name: 'Close',
    accounts: ['Account', 'Recipient'],
    optionalAccounts: ['Authority', 'Program'],
    read: noArgs,
  },
  {
    name: 'Extend Program',
    accounts: ['Program Data', 'Program'],
    optionalAccounts: ['System Program', 'Payer'],
    read: (r) => ({ args: { additionalBytes: r.u32() } }),
  },
  {
    name: 'Set Authority Checked',
    accounts: ['Account', 'Current Authority', 'New Authority'],
    read: (r, account) => ({ args: { newAuthority: account('New Authority') } }),
  },
];

export const LOADER_PROGRAM: NativeProgram = {
  programId: 'BPFLoaderUpgradeab1e11111111111111111111111',
  programName: 'BPF Upgradeable Loader',
  unknownName: 'Unknown BPF Loader Instruction',
  layout: (reader) => LAYOUTS[reader.u32()],
};
