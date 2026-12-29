import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ComputeBudgetProgram,
  SYSVAR_CLOCK_PUBKEY,
  SYSVAR_RENT_PUBKEY,
  SystemProgram,
} from '@solana/web3.js';
import { LOADER_PROGRAM } from './loader.ts';
import { COMPUTE_BUDGET_PROGRAM } from './computeBudget.ts';
import { UNREADABLE_WARNING, trailingBytesWarning } from './decode.ts';
import { decodeIx, key, meta, u32, u64 } from './testHelpers.ts';

const programData = key();
const program = key();
const buffer = key();
const spill = key();
const vault = key();
const next = key();

// Layouts and accounts: `UpgradeableLoaderInstruction` in solana-loader-v3-interface 7.0.0.
describe('upgradeable loader', () => {
  test('Upgrade keeps the data the summary needs', () => {
    const decoded = decodeIx(LOADER_PROGRAM, {
      data: u32(3),
      keys: [
        meta(programData),
        meta(program),
        meta(buffer),
        meta(spill),
        meta(SYSVAR_RENT_PUBKEY),
        meta(SYSVAR_CLOCK_PUBKEY),
        meta(vault, true),
      ],
    });
    assert.equal(decoded.instructionName, 'Upgrade');
    assert.deepEqual(decoded.data, {
      programData: programData.toBase58(),
      program: program.toBase58(),
      buffer: buffer.toBase58(),
      spillAddress: spill.toBase58(),
      authority: vault.toBase58(),
    });
    assert.equal(decoded.accounts[6].name, 'Authority');
    assert.equal(decoded.warnings, undefined);
  });

  test('SetAuthority shows the new authority, or that there is none', () => {
    const keys = [meta(programData), meta(vault, true), meta(next)];
    const changed = decodeIx(LOADER_PROGRAM, { data: u32(4), keys });
    assert.equal(changed.instructionName, 'Set Authority');
    assert.deepEqual(changed.args, { newAuthority: next.toBase58() });
    assert.equal(changed.warnings, undefined);

    const removed = decodeIx(LOADER_PROGRAM, { data: u32(4), keys: keys.slice(0, 2) });
    assert.deepEqual(removed.args, { newAuthority: 'None' });
    assert.match(removed.warnings![0], /never be upgraded again/);
  });

  test('Write counts only the program bytes', () => {
    const decoded = decodeIx(LOADER_PROGRAM, {
      data: Buffer.concat([u32(1), u32(1000), u64(3n), Buffer.from([1, 2, 3])]),
      keys: [meta(buffer), meta(vault, true)],
    });
    assert.deepEqual(decoded.args, { offset: 1000, dataLength: 3 });
    assert.equal(decoded.warnings, undefined);
  });

  test('ExtendProgram, short data and unknown types', () => {
    const keys = [meta(programData), meta(program), meta(SystemProgram.programId), meta(vault)];
    const extend = decodeIx(LOADER_PROGRAM, { data: Buffer.concat([u32(6), u32(10_240)]), keys });
    assert.deepEqual(extend.args, { additionalBytes: 10_240 });
    assert.equal(extend.warnings, undefined);
    const short = decodeIx(LOADER_PROGRAM, { data: u32(6), keys });
    assert.equal(short.instructionName, 'Extend Program');
    assert.deepEqual(short.warnings, [UNREADABLE_WARNING]);
    const empty = decodeIx(LOADER_PROGRAM, { data: Buffer.alloc(0), keys });
    assert.equal(empty.instructionName, 'Unknown BPF Loader Instruction');
    assert.deepEqual(empty.warnings, [UNREADABLE_WARNING]);
  });
});

describe('compute budget', () => {
  test('instructions from web3.js', () => {
    const limit = decodeIx(
      COMPUTE_BUDGET_PROGRAM,
      ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 })
    );
    assert.equal(limit.instructionName, 'Set Compute Unit Limit');
    assert.deepEqual(limit.args, { units: 200_000 });
    const price = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 5n });
    assert.deepEqual(decodeIx(COMPUTE_BUDGET_PROGRAM, price).args, { microLamports: '5' });
    assert.deepEqual(
      decodeIx(COMPUTE_BUDGET_PROGRAM, {
        data: Buffer.concat([price.data, Buffer.alloc(1)]),
        keys: [],
      }).warnings,
      [trailingBytesWarning(1)]
    );
    const heap = decodeIx(
      COMPUTE_BUDGET_PROGRAM,
      ComputeBudgetProgram.requestHeapFrame({ bytes: 32_768 })
    );
    assert.deepEqual(heap.args, { bytes: 32_768 });
  });

  test('short data does not throw', () => {
    for (const data of [Buffer.alloc(0), Buffer.from([2, 1])]) {
      assert.deepEqual(decodeIx(COMPUTE_BUDGET_PROGRAM, { data, keys: [] }).warnings, [
        UNREADABLE_WARNING,
      ]);
    }
  });
});
