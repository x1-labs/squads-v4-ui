import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mintToPreflight, priorMintedAmount, readMintTo, supplyIncreasePercent } from './mintTo.ts';
import { KinobiIdlParser } from '../idls/kinobiParser.ts';

const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
// X1 Labs proposal 200: mint XUNI from the vault to a holder's token account.
const VAULT = '2sXr5THr5ZAwSfuJAc1KogPKZ2uKkhfNUAtEvNw5Q6Z7';
const XUNI = 'XUNigZPoe8f657NkRf7KF8tqj9ekouT4SoECsD6G2Bm';
const DEST = 'G4i4Mzmw7Hd4LopsfB4qZKkxPsTbM1mbxDHrpZsCh7rT';
const HOLDER = 'BhuFGhEEDwi8hFKy4qw2sfhPoUxAHtSjqn3mjrBMTqa6';

const idl = JSON.parse(
  readFileSync(new URL('../idls/token_program.json', import.meta.url), 'utf8')
);

function decoded(hex: string, accounts: string[]) {
  const parsed = new KinobiIdlParser(idl).decodeInstruction(Buffer.from(hex, 'hex'));
  assert.ok(parsed);
  const names = ['mint', 'token', 'mintAuthority'];
  return {
    programId: TOKEN_2022,
    instructionName: parsed.name,
    args: parsed.data,
    accounts: accounts.map((pubkey, i) => ({
      name: names[i],
      pubkey,
      isSigner: i === 2,
      isWritable: i < 2,
    })),
  } as any;
}

const mintState = {
  owner: TOKEN_2022,
  decimals: 9,
  supply: BigInt('118215868320001480'),
  mintAuthority: VAULT,
};
const destState = { mint: XUNI, owner: HOLDER, frozen: false };

describe('readMintTo', () => {
  test('reads MintToChecked from the on-chain proposal bytes', () => {
    const ix = readMintTo(decoded('0e006c87509b42240009', [XUNI, DEST, VAULT]));
    assert.equal(ix.mint, XUNI);
    assert.equal(ix.destination, DEST);
    assert.equal(ix.authority, VAULT);
    assert.equal(ix.amount, BigInt('10206334000000000'));
    assert.equal(ix.decimals, 9);
  });

  test('MintTo has no decimals', () => {
    const ix = readMintTo(decoded('0700e40b5402000000', [XUNI, DEST, VAULT]));
    assert.equal(ix.amount, BigInt(10_000_000_000));
    assert.equal(ix.decimals, null);
  });

  test('falls back to account positions when names are missing', () => {
    const ix = readMintTo({
      args: { amount: '5' },
      accounts: [XUNI, DEST, VAULT].map((pubkey) => ({ name: 'x', pubkey })),
    } as any);
    assert.deepEqual([ix.mint, ix.destination, ix.authority], [XUNI, DEST, VAULT]);
  });
});

describe('mintToPreflight', () => {
  const ix = readMintTo(decoded('0e006c87509b42240009', [XUNI, DEST, VAULT]));
  const errors = (r: ReturnType<typeof mintToPreflight>) => r.rejections.map((x) => x.error);

  test('passes for the proposal as the chain stands', () => {
    const r = mintToPreflight(TOKEN_2022, ix, mintState, destState);
    assert.deepEqual(r, { rejections: [], unverified: [] });
  });

  test('unreadable accounts are unverified, not rejected', () => {
    const r = mintToPreflight(TOKEN_2022, ix, undefined, destState);
    assert.equal(r.rejections.length, 0);
    assert.equal(r.unverified.length, 1);
  });

  test('missing mint is rejected and stops further checks', () => {
    assert.deepEqual(errors(mintToPreflight(TOKEN_2022, ix, null, destState)), [
      'InvalidAccountData',
    ]);
  });

  test('flags each guard the token program applies', () => {
    assert.deepEqual(errors(mintToPreflight(TOKEN, ix, mintState, destState)), [
      'IncorrectProgramId',
    ]);
    assert.deepEqual(errors(mintToPreflight(TOKEN_2022, ix, mintState, null)), [
      'UninitializedState',
    ]);
    assert.deepEqual(
      errors(mintToPreflight(TOKEN_2022, ix, mintState, { ...destState, frozen: true })),
      ['AccountFrozen']
    );
    assert.deepEqual(
      errors(mintToPreflight(TOKEN_2022, ix, mintState, { ...destState, mint: VAULT })),
      ['MintMismatch']
    );
    assert.deepEqual(
      errors(mintToPreflight(TOKEN_2022, ix, { ...mintState, decimals: 6 }, destState)),
      ['MintDecimalsMismatch']
    );
    assert.deepEqual(
      errors(mintToPreflight(TOKEN_2022, ix, { ...mintState, mintAuthority: null }, destState)),
      ['FixedSupply']
    );
    assert.deepEqual(
      errors(mintToPreflight(TOKEN_2022, ix, { ...mintState, mintAuthority: HOLDER }, destState)),
      ['OwnerMismatch']
    );
    assert.deepEqual(
      errors(
        mintToPreflight(
          TOKEN_2022,
          ix,
          { ...mintState, supply: BigInt('18446744073709551615') },
          destState
        )
      ),
      ['Overflow']
    );
  });

  test('a destination an earlier instruction creates is not missing', () => {
    assert.deepEqual(errors(mintToPreflight(TOKEN_2022, ix, mintState, null, true)), []);
    // It can't be created over something that is already there.
    assert.deepEqual(
      errors(mintToPreflight(TOKEN_2022, ix, mintState, 'not-a-token-account', true)),
      ['InvalidAccountData']
    );
  });

  test('MintTo skips the decimals check', () => {
    const plain = { ...ix, decimals: null };
    const r = mintToPreflight(TOKEN_2022, plain, { ...mintState, decimals: 6 }, destState);
    assert.equal(r.rejections.length, 0);
  });
});

describe('supplyIncreasePercent', () => {
  test('the XUNI mint in proposal 200', () => {
    assert.equal(
      supplyIncreasePercent(BigInt('118215868320001480'), BigInt('10206334000000000')),
      '8.63%'
    );
  });
  test('small and degenerate cases', () => {
    assert.equal(supplyIncreasePercent(BigInt(1000), BigInt(1)), '0.1000%');
    assert.equal(supplyIncreasePercent(BigInt(10) ** BigInt(18), BigInt(1)), '<0.000001%');
    assert.equal(supplyIncreasePercent(BigInt(0), BigInt(5)), null);
  });
});

describe('priorMintedAmount', () => {
  test('sums earlier mints of the same token only', () => {
    const xuni = decoded('0e006c87509b42240009', [XUNI, DEST, VAULT]);
    const other = decoded('0e00b0be8a786e560009', [VAULT, DEST, VAULT]);
    const transfer = { ...xuni, instructionName: 'TransferChecked' };
    assert.equal(
      priorMintedAmount(XUNI, [xuni, other, transfer, xuni]),
      BigInt('20412668000000000')
    );
    assert.equal(priorMintedAmount(XUNI, undefined), BigInt(0));
    assert.equal(priorMintedAmount(undefined, [xuni]), BigInt(0));
  });
});
