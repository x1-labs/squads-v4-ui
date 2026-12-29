import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, PublicKey } from '@solana/web3.js';
import { MINT_SIZE, MintLayout, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import type { AccountInfo } from '@solana/web3.js';
import {
  compareMintDecimals,
  describeCollectorChange,
  describeVaultChange,
  readMintInfo,
  vaultBefore,
} from './tokenChecks.ts';
import { ROLE_TYPES, formatDuration, formatLimit, formatTokenUnits } from './values.ts';
import type { DecodedInstruction } from '../transaction/simpleDecoder.ts';

const key = () => Keypair.generate().publicKey.toBase58();
const UNSET = PublicKey.default.toBase58();

describe('exact amounts', () => {
  test('never cuts digits', () => {
    assert.equal(formatTokenUnits('1234567890', 9, 'X'), '1.23456789 X');
    assert.equal(formatTokenUnits('1', 9, 'X'), '0.000000001 X');
    assert.equal(formatTokenUnits('99999', 6), '0.099999');
    assert.equal(formatTokenUnits('1500000', 6), '1.5');
    assert.equal(formatLimit('1000001', 6, 'X'), '1.000001 X');
  });

  test('says base units when the decimals are unknown, unlike a token with none', () => {
    assert.equal(formatTokenUnits('1500', null), `${(1500).toLocaleString()} base units`);
    assert.equal(formatTokenUnits('1', null), '1 base unit');
    assert.equal(formatTokenUnits('1500', 0, 'X'), `${(1500).toLocaleString()} X`);
  });

  test('durations are exact', () => {
    assert.equal(formatDuration(0), 'No delay');
    assert.equal(formatDuration(3601), '1 hour 1 second');
    assert.equal(formatDuration(86_400 * 2 + 90), '2 days 1 minute 30 seconds');
    assert.equal(formatDuration('-5'), '-5 seconds');
    assert.equal(formatDuration(undefined), '—');
  });
});

describe('role descriptions', () => {
  test('match what the program lets each role do', () => {
    assert.match(ROLE_TYPES.Pauser.limits, /unpause/);
    assert.doesNotMatch(ROLE_TYPES.Pauser.description, /unpause|resume/);
    assert.match(ROLE_TYPES.FeeManager.description, /receives/);
    assert.match(ROLE_TYPES.Registrar.description, /no rights/);
    for (const power of [/unpause/, /limits/, /fees/, /receives/, /review/, /release/]) {
      assert.match(ROLE_TYPES.OperationsAdmin.description, power);
    }
  });
});

describe('mint decimals of a token being registered', () => {
  const mint = Keypair.generate().publicKey;
  const mintAccount = (decimals: number, owner = TOKEN_PROGRAM_ID): AccountInfo<Buffer> => {
    const data = Buffer.alloc(MINT_SIZE);
    MintLayout.encode(
      {
        mintAuthorityOption: 0,
        mintAuthority: PublicKey.default,
        supply: BigInt(0),
        decimals,
        isInitialized: true,
        freezeAuthorityOption: 0,
        freezeAuthority: PublicKey.default,
      },
      data
    );
    return { data, owner, executable: false, lamports: 1 };
  };

  test('reads the decimals from the mint and nothing else', () => {
    assert.deepEqual(readMintInfo(mint, mintAccount(6)), { state: 'found', decimals: 6 });
    assert.deepEqual(readMintInfo(mint, null), { state: 'missing' });
    assert.deepEqual(readMintInfo(mint, mintAccount(6, Keypair.generate().publicKey)), {
      state: 'not-a-mint',
    });
  });

  test('is clean only when both numbers are known and equal', () => {
    assert.equal(compareMintDecimals(6, { state: 'found', decimals: 6 }).status, 'match');
    const wrong = compareMintDecimals(9, { state: 'found', decimals: 6 });
    assert.equal(wrong.status, 'mismatch');
    assert.match(wrong.text, /mint has 6 decimals.*registers 9/);
    for (const state of ['loading', 'failed', 'missing', 'not-a-mint'] as const) {
      const result = compareMintDecimals(6, { state });
      assert.equal(result.status, 'unknown', state);
      assert.ok(result.text, state);
    }
    assert.equal(compareMintDecimals(null, { state: 'found', decimals: 6 }).status, 'unknown');
  });
});

describe('fee collector', () => {
  const [a, b] = [key(), key()];

  test('a new account is a change, also when none was set before', () => {
    assert.equal(describeCollectorChange(b, a).kind, 'changed');
    assert.equal(describeCollectorChange(b, UNSET).kind, 'first');
    assert.equal(describeCollectorChange(UNSET, a).kind, 'cleared');
    assert.equal(describeCollectorChange(a, a).kind, 'same');
    assert.equal(describeCollectorChange(UNSET, UNSET).kind, 'same');
  });

  test('is unknown without both addresses', () => {
    assert.equal(describeCollectorChange(b, undefined).kind, 'unknown');
    assert.equal(describeCollectorChange(b, null).kind, 'unknown');
    assert.equal(describeCollectorChange(undefined, a).kind, 'unknown');
  });
});

describe('recorded vault total', () => {
  test('tells lowered, raised, same and unknown apart', () => {
    const kind = (before: bigint | null | undefined, next: bigint | null, loading = false) =>
      describeVaultChange(before, next, loading).kind;
    assert.equal(kind(BigInt(10), BigInt(4)), 'lowered');
    assert.equal(kind(BigInt(10), BigInt(0)), 'lowered');
    assert.equal(kind(BigInt(10), BigInt(11)), 'raised');
    assert.equal(kind(BigInt(10), BigInt(10)), 'same');
    assert.equal(kind(undefined, BigInt(10)), 'unknown');
    assert.equal(kind(null, BigInt(10)), 'unknown');
    assert.equal(kind(BigInt(10), null), 'unknown');
    assert.equal(kind(BigInt(10), BigInt(4), true), 'unknown');
  });

  test('missing, unreadable and loading read differently', () => {
    const texts = [
      describeVaultChange(null, BigInt(1), false).text,
      describeVaultChange(undefined, BigInt(1), false).text,
      describeVaultChange(undefined, BigInt(1), true).text,
    ];
    assert.equal(new Set(texts).size, 3);
    assert.match(texts[0], /does not exist/);
    assert.match(texts[1], /could not be read/);
  });

  test('earlier instructions in the proposal set the old total', () => {
    const [program, vault, mint] = [key(), key(), key()];
    const ix = (instructionName: string, args = {}, address = vault) =>
      ({
        programId: program,
        instructionName,
        args,
        accounts: [
          { name: 'vault', pubkey: address },
          { name: 'token_mint', pubkey: mint },
        ],
      }) as unknown as DecodedInstruction;
    const onChain = { mint, totalLocked: BigInt(7) };

    assert.deepEqual(vaultBefore(null, [ix('InitializeVault')], program, vault), {
      mint,
      totalLocked: BigInt(0),
    });
    assert.deepEqual(
      vaultBefore(onChain, [ix('SetVaultBalance', { total_locked: '3' })], program, vault),
      { mint, totalLocked: BigInt(3) }
    );
    assert.deepEqual(vaultBefore(onChain, [ix('InitializeVault', {}, key())], program, vault), {
      mint,
      totalLocked: BigInt(7),
    });
    assert.equal(vaultBefore(undefined, [], program, vault), undefined);
    assert.equal(vaultBefore(null, undefined, program, vault), null);
  });
});
