import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BorshInstructionCoder } from '@coral-xyz/anchor';
import { AccountLayout, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { Keypair, PublicKey, SystemProgram } from '@solana/web3.js';
import {
  createDepositSolInstruction,
  describeDepositSolSimulationError,
  minimumPoolTokensOut,
  poolTokenAccountProblem,
  quoteDepositSol,
  type DepositSolPoolState,
} from './depositSol.ts';

// X1 Delegation Pool at epoch 487, read from mainnet.
const pool: DepositSolPoolState = {
  totalLamports: 334_007_391_795_271_159n,
  poolTokenSupply: 331_689_759_997_196_984n,
  solDepositFee: { numerator: 1n, denominator: 1000n },
};

describe('quoteDepositSol', () => {
  test('matches what mainnet minted in simulation for a deposit of 1', () => {
    assert.deepEqual(quoteDepositSol(pool, 1_000_000_000n), {
      poolTokens: 992_068_074n,
      feePoolTokens: 993_062n,
    });
  });

  test('an empty pool mints one to one', () => {
    const empty = { ...pool, totalLamports: 0n, poolTokenSupply: 0n };
    assert.deepEqual(quoteDepositSol(empty, 5_000n), { poolTokens: 4_995n, feePoolTokens: 5n });
  });

  test('a pool without a fee, and one that takes everything', () => {
    const free = { ...pool, solDepositFee: { numerator: 0n, denominator: 0n } };
    assert.equal(quoteDepositSol(free, 1_000_000_000n).poolTokens, 993_061_136n);
    const all = { ...pool, solDepositFee: { numerator: 1n, denominator: 1n } };
    assert.equal(quoteDepositSol(all, 1_000_000_000n).poolTokens, 0n);
  });
});

describe('minimumPoolTokensOut', () => {
  test('allows half a percent, rounded up', () => {
    assert.equal(minimumPoolTokensOut(1_000n), 995n);
    assert.equal(minimumPoolTokensOut(1_001n), 996n);
  });

  test('never becomes 0 for a deposit that mints something', () => {
    assert.equal(minimumPoolTokensOut(1n), 1n);
  });

  test('a fee raised after the proposal falls below it', () => {
    const minimum = minimumPoolTokensOut(quoteDepositSol(pool, 1_000_000_000n).poolTokens);
    const raised = { ...pool, solDepositFee: { numerator: 1n, denominator: 100n } };
    assert.ok(quoteDepositSol(raised, 1_000_000_000n).poolTokens < minimum);
  });
});

const key = () => Keypair.generate().publicKey;

describe('createDepositSolInstruction', () => {
  const accounts = {
    programId: key(),
    stakePool: key(),
    withdrawAuthority: key(),
    reserveStake: key(),
    fundingAccount: key(),
    destinationPoolAccount: key(),
    managerFeeAccount: key(),
    referralPoolAccount: key(),
    poolMint: key(),
    tokenProgramId: TOKEN_PROGRAM_ID,
  };
  // Above 2^53, where a JS number loses the last digits.
  const lamports = 244_169_440_391_520_049n;
  const ix = createDepositSolInstruction({
    ...accounts,
    lamports,
    minimumPoolTokensOut: 243_000_000_000_000_001n,
  });
  const idl = JSON.parse(readFileSync(new URL('../idls/stake_pool.json', import.meta.url), 'utf8'));
  const idlInstruction = idl.instructions.find((i: any) => i.name === 'depositSolWithSlippage');

  test('decodes with the bundled IDL to the exact amounts', () => {
    const decoded = new BorshInstructionCoder(idl).decode(ix.data) as any;
    assert.equal(decoded.name, 'depositSolWithSlippage');
    assert.equal(decoded.data.lamportsIn.toString(), lamports.toString());
    assert.equal(decoded.data.minimumPoolTokensOut.toString(), '243000000000000001');
  });

  test('passes the accounts in the order the IDL lists them', () => {
    const at = (name: string) =>
      ix.keys[idlInstruction.accounts.findIndex((a: any) => a.name === name)];
    assert.ok(at('stakePool').pubkey.equals(accounts.stakePool));
    assert.ok(at('fundingAccount').pubkey.equals(accounts.fundingAccount));
    assert.ok(at('fundingAccount').isSigner);
    assert.ok(at('destinationPoolAccount').pubkey.equals(accounts.destinationPoolAccount));
    assert.ok(at('referrerPoolAccount').pubkey.equals(accounts.referralPoolAccount));
    assert.ok(at('poolMint').pubkey.equals(accounts.poolMint));
    assert.ok(at('tokenProgram').pubkey.equals(TOKEN_PROGRAM_ID));
    // Only the paying vault signs: nobody else has to co-sign the execution.
    assert.equal(ix.keys.filter((k) => k.isSigner).length, 1);
  });
});

describe('poolTokenAccountProblem', () => {
  const mint = key();
  const [vault] = PublicKey.findProgramAddressSync([Buffer.from('vault')], key());
  const address = getAssociatedTokenAddressSync(mint, vault, true, TOKEN_PROGRAM_ID);
  const expected = { address, mint, vault, tokenProgramId: TOKEN_PROGRAM_ID };

  const tokenAccount = (over: Record<string, unknown> = {}) => {
    const data = Buffer.alloc(AccountLayout.span);
    AccountLayout.encode(
      {
        mint,
        owner: vault,
        amount: 0n,
        delegateOption: 0,
        delegate: PublicKey.default,
        state: 1,
        isNativeOption: 0,
        isNative: 0n,
        delegatedAmount: 0n,
        closeAuthorityOption: 0,
        closeAuthority: PublicKey.default,
        ...over,
      },
      data
    );
    return { data, owner: TOKEN_PROGRAM_ID, lamports: 2_039_280, executable: false };
  };

  test('accepts the account the vault owns', () => {
    assert.equal(poolTokenAccountProblem(tokenAccount(), expected), null);
  });

  test('accepts an account that is yet to be created, even if someone sent lamports to it', () => {
    assert.equal(poolTokenAccountProblem(null, expected), null);
    const dusted = {
      data: Buffer.alloc(0),
      owner: SystemProgram.programId,
      lamports: 1,
      executable: false,
    };
    assert.equal(poolTokenAccountProblem(dusted, expected), null);
  });

  test('refuses an account the vault no longer owns', () => {
    const owner = key();
    assert.match(
      poolTokenAccountProblem(tokenAccount({ owner }), expected)!,
      new RegExp(owner.toBase58())
    );
  });

  test('refuses anything that is not a token account of this pool', () => {
    assert.ok(poolTokenAccountProblem(tokenAccount({ mint: key() }), expected));
    assert.ok(poolTokenAccountProblem({ ...tokenAccount(), owner: key() }, expected));
    assert.ok(poolTokenAccountProblem({ ...tokenAccount(), data: Buffer.alloc(3) }, expected));
  });

  // It can only be closed while empty, and only for the vault can it be created again.
  test('does not refuse a foreign close authority', () => {
    const info = tokenAccount({ closeAuthorityOption: 1, closeAuthority: key() });
    assert.equal(poolTokenAccountProblem(info, expected), null);
  });
});

describe('describeDepositSolSimulationError', () => {
  const custom = (code: number) => JSON.stringify({ InstructionError: [1, { Custom: code }] });

  test('names the causes a proposer can act on', () => {
    assert.match(
      describeDepositSolSimulationError({
        error: custom(39),
        logs: ['Program log: Error: instruction exceeds desired slippage limit'],
      }),
      /fewer pool tokens/
    );
    assert.match(
      describeDepositSolSimulationError({
        error: custom(17),
        logs: [
          'Program log: Error: First update old validator stake account balances and then pool stake balance',
        ],
      }),
      /new epoch/
    );
    assert.match(
      describeDepositSolSimulationError({
        error: custom(1),
        logs: ['Transfer: insufficient lamports 5, need 10'],
      }),
      /vault does not have enough/
    );
    assert.match(
      describeDepositSolSimulationError({ error: '"InsufficientFundsForFee"' }),
      /connected wallet/
    );
  });

  test('passes anything else through', () => {
    // 17 is also the token program's AccountFrozen.
    const frozen = { error: custom(17), logs: ['Program log: Error: Account is frozen'] };
    assert.match(describeDepositSolSimulationError(frozen), /"Custom":17/);
  });
});
