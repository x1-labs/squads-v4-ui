import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { SystemProgram } from '@solana/web3.js';
import { decodeConfigAction, isUnreadAction } from './configAction.ts';
import { SYSTEM_PROGRAM } from './native/system.ts';
import { decodeIx, key } from './native/testHelpers.ts';
import type { DecodedInstruction } from './simpleDecoder.ts';
import { unreadParts } from './unread.ts';

const parts = (...instructions: DecodedInstruction[]) => unreadParts({ instructions, signers: [] });

const instruction = (fields: Partial<DecodedInstruction>): DecodedInstruction => ({
  programId: key().toBase58(),
  programName: 'Test Program',
  instructionName: 'Test',
  accounts: [],
  args: {},
  ...fields,
});

const transfer = SystemProgram.transfer({ fromPubkey: key(), toPubkey: key(), lamports: 5 });

describe('unreadParts', () => {
  test('is empty when every instruction was read', () => {
    assert.deepEqual(parts(decodeIx(SYSTEM_PROGRAM, transfer), instruction({})), []);
  });

  test('is empty for a warning about something that was read', () => {
    const assign = SystemProgram.assign({ accountPubkey: key(), programId: key() });
    const decoded = decodeIx(SYSTEM_PROGRAM, assign);
    assert.ok(decoded.warnings?.length);
    assert.deepEqual(parts(decoded), []);
  });

  test('names native instructions whose data ends too early, goes on or is unknown', () => {
    const { data, keys } = transfer;
    const read = (bytes: Buffer) => decodeIx(SYSTEM_PROGRAM, { data: bytes, keys });
    assert.deepEqual(
      parts(
        read(data.subarray(0, 8)),
        read(data),
        read(Buffer.concat([data, Buffer.from([1])])),
        read(Buffer.from([99, 0, 0, 0]))
      ),
      [
        'Instruction #1: Transfer (System Program)',
        'Instruction #3: Transfer (System Program)',
        'Instruction #4: Unknown System Instruction (System Program)',
      ]
    );
  });

  test('gives the address of an unknown program', () => {
    const unknown = instruction({
      programName: 'Unknown Program',
      instructionTitle: 'Unknown Instruction',
      isPartlyUnread: true,
    });
    assert.deepEqual(parts(unknown), [
      `Instruction #1: Unknown Instruction (Unknown Program ${unknown.programId})`,
    ]);
  });

  test('says which transaction of a batch an instruction belongs to', () => {
    const missing = instruction({
      programId: 'Unknown',
      programName: 'Unknown Program',
      instructionTitle: 'Could not load this transaction',
      isPartlyUnread: true,
      batchTransaction: { number: 2, size: 3, isExecuted: false },
    });
    assert.deepEqual(parts(instruction({}), missing), [
      'Instruction #2, batch transaction 2 of 3: Could not load this transaction (Unknown Program)',
    ]);
  });

  test('covers a transaction that could not be decoded at all', () => {
    assert.deepEqual(unreadParts({ instructions: [], signers: [], error: 'No answer.' }), [
      'The whole transaction. No answer.',
    ]);
  });
});

test('isUnreadAction finds the config actions that were not read', () => {
  const read = [
    { __kind: 'ChangeThreshold', newThreshold: 2 },
    { __kind: 'SetRentCollector', newRentCollector: key() },
  ];
  const unread = [null, {}, { __kind: 'SetTimeLock' }];
  const check = (action: unknown) => isUnreadAction(decodeConfigAction(action));
  assert.deepEqual(read.map(check), [false, false]);
  assert.deepEqual(unread.map(check), [true, true, true]);
});
