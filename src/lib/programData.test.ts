import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, PublicKey } from '@solana/web3.js';
import {
  BPF_LOADER_UPGRADEABLE_ID,
  checkedProgramDataAddress,
  deriveProgramDataAddress,
} from './programData.ts';

// The Squads v4 program and its program data account on Solana mainnet.
const programAddress = 'SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf';
const programDataAddress = 'Fy3YMJCvwbAXUgUM5b91ucUVA3jYzwWLHL3MwBqKsh8n';

test('derives the address that the loader uses on chain', () => {
  assert.equal(
    deriveProgramDataAddress(new PublicKey(programAddress)).toBase58(),
    programDataAddress
  );
});

test('uses the upgradeable loader, not the older ones', () => {
  assert.equal(BPF_LOADER_UPGRADEABLE_ID.toBase58(), 'BPFLoaderUpgradeab1e11111111111111111111111');
});

describe('checkedProgramDataAddress', () => {
  test('returns the address when the RPC reports the derived one', () => {
    assert.equal(
      checkedProgramDataAddress({ programAddress, programDataAddress }).toBase58(),
      programDataAddress
    );
  });

  test('refuses the program data address of another program', () => {
    const other = deriveProgramDataAddress(Keypair.generate().publicKey).toBase58();
    assert.throws(
      () => checkedProgramDataAddress({ programAddress, programDataAddress: other }),
      (error: Error) => error.message.includes(other) && error.message.includes(programDataAddress)
    );
  });

  test('refuses a missing address', () => {
    assert.throws(() => checkedProgramDataAddress({ programAddress, programDataAddress: '' }));
  });
});
