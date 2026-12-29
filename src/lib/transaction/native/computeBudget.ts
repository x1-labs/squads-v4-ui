import type { Layout, NativeProgram } from './decode';

/**
 * By tag. Source: `ComputeBudgetInstruction` in solana-compute-budget-interface 3.0.0, and
 * web3.js for the old tag 0.
 */
const LAYOUTS: Layout[] = [
  {
    name: 'Request Units (Deprecated)',
    read: (r) => ({ args: { units: r.u32(), additionalFee: r.u32() } }),
  },
  { name: 'Request Heap Frame', read: (r) => ({ args: { bytes: r.u32() } }) },
  { name: 'Set Compute Unit Limit', read: (r) => ({ args: { units: r.u32() } }) },
  {
    name: 'Set Compute Unit Price',
    read: (r) => ({ args: { microLamports: r.u64().toString() } }),
  },
  { name: 'Set Loaded Accounts Data Size Limit', read: (r) => ({ args: { bytes: r.u32() } }) },
];

export const COMPUTE_BUDGET_PROGRAM: NativeProgram = {
  programId: 'ComputeBudget111111111111111111111111111111',
  programName: 'Compute Budget Program',
  unknownName: 'Unknown Compute Budget Instruction',
  layout: (reader) => LAYOUTS[reader.u8()],
};
