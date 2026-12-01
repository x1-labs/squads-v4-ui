import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import anchor from '@coral-xyz/anchor';
import {
  BURN_LEDGER_PROGRAM_ID,
  burnKind,
  campaignTag,
  describeBurnKind,
  splitRecordId,
} from './values.ts';
import { detectIdlFormat, isAnchorCompatible } from '../idls/idlFormats.ts';

// Anchor ships CJS; Node's ESM loader can't see `BN` as a named export.
const { BN, BorshInstructionCoder } = anchor;

const idl = JSON.parse(readFileSync(new URL('../idls/burn_ledger.json', import.meta.url), 'utf8'));

function tag(text: string): number[] {
  const bytes = new Array(16).fill(0);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

describe('burn-ledger IDL', () => {
  test('is the deployed program and decodes with the Anchor coder', () => {
    assert.equal(idl.address, BURN_LEDGER_PROGRAM_ID);
    assert.ok(isAnchorCompatible(detectIdlFormat(idl).format));
  });

  test('burn data round-trips: id, campaign, amount, kind', () => {
    const coder = new BorshInstructionCoder(idl);
    const data = coder.encode('burn', {
      id: new BN(1 << 8),
      campaign: tag('XLT-548'),
      amount: new BN('3548000000'),
      kind: { PoolReserve: {} },
    });
    // Anchor discriminator: sha256("global:burn")[..8], as the xnt-burn CLI builds it.
    const disc = createHash('sha256').update('global:burn').digest().subarray(0, 8);
    assert.deepEqual([...data.subarray(0, 8)], [...disc]);

    const decoded = coder.decode(data);
    assert.equal(decoded?.name, 'burn');
    const args = decoded!.data as Record<string, unknown>;
    assert.equal(String(args.amount), '3548000000');
    assert.equal(campaignTag(args.campaign), 'XLT-548');
    assert.equal(burnKind(args.kind), 'PoolReserve');
    assert.deepEqual(splitRecordId(args.id), { txIndex: BigInt(1), position: 0 });
  });
});

describe('campaignTag', () => {
  test('reads a zero-padded tag and a full 16-byte tag', () => {
    assert.equal(campaignTag(tag('XLT-548')), 'XLT-548');
    assert.equal(campaignTag(tag('ABCDEFGHIJKLMNOP')), 'ABCDEFGHIJKLMNOP');
    assert.equal(campaignTag(Uint8Array.from(tag('XLT-548'))), 'XLT-548');
  });

  test('rejects what the program rejects', () => {
    assert.equal(campaignTag(tag('')), null); // empty
    assert.equal(campaignTag(tag('XLT 548')), null); // space is not graphic
    const gap = tag('XLT');
    gap[5] = 0x41; // byte after the padding starts
    assert.equal(campaignTag(gap), null);
    assert.equal(campaignTag(tag('XLT').slice(0, 15)), null); // wrong length
    assert.equal(campaignTag(undefined), null);
  });
});

describe('burnKind', () => {
  test('maps every BurnKind variant, as Anchor 0.31 or older coders name it', () => {
    for (const v of idl.types.find((t: any) => t.name === 'BurnKind').type.variants) {
      const camel = v.name.charAt(0).toLowerCase() + v.name.slice(1);
      assert.equal(burnKind({ [v.name]: {} }), v.name);
      assert.equal(burnKind({ [camel]: {} }), v.name);
      assert.notEqual(describeBurnKind(burnKind({ [v.name]: {} })), 'Unknown kind');
    }
    assert.equal(burnKind({ nope: {} }), null);
  });
});

describe('splitRecordId', () => {
  test('splits the xnt-burn numbering', () => {
    assert.deepEqual(splitRecordId(new BN((2 << 8) | 1)), { txIndex: BigInt(2), position: 1 });
    assert.equal(splitRecordId(undefined), null);
  });
});
