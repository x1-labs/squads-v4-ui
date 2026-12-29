import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
} from '@solana/web3.js';
import {
  AccountLayout,
  AccountState,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from '@solana/spl-token';
import { balanceChanges, importProblem, reviewImport, storedMessage } from './importReview';

const key = () => Keypair.generate().publicKey;
const vault = key();
const wallet = key();
const message = (payerKey: PublicKey, instructions: TransactionInstruction[]) =>
  new TransactionMessage({ payerKey, instructions, recentBlockhash: key().toBase58() });
const transfer = (fromPubkey: PublicKey) =>
  SystemProgram.transfer({ fromPubkey, toPubkey: key(), lamports: 1 });

describe('reviewImport', () => {
  it('accepts a message that only the vault signs', () => {
    assert.deepEqual(reviewImport(message(vault, [transfer(vault)]), vault, wallet), {
      payer: vault.toBase58(),
      vaultSigns: true,
      otherSigners: [],
    });
  });

  it('reports the connected wallet as an extra signer', () => {
    const review = reviewImport(message(vault, [transfer(wallet)]), vault, wallet);
    assert.deepEqual(review.otherSigners, [{ address: wallet.toBase58(), isWallet: true }]);
  });

  it('reports a payer that is not the vault, once', () => {
    const payer = key();
    const review = reviewImport(message(payer, [transfer(payer), transfer(vault)]), vault, wallet);
    assert.equal(review.vaultSigns, true);
    assert.deepEqual(review.otherSigners, [{ address: payer.toBase58(), isWallet: false }]);
  });

  it('says when the vault does not sign at all, as with a message for another vault', () => {
    const other = key();
    const review = reviewImport(message(other, [transfer(other)]), vault, wallet);
    assert.equal(review.vaultSigns, false);
    assert.equal(review.payer, other.toBase58());
  });

  it('does not count the vault as a signer when an instruction only names it', () => {
    const other = key();
    const pay = SystemProgram.transfer({ fromPubkey: other, toPubkey: vault, lamports: 1 });
    assert.equal(reviewImport(message(other, [pay]), vault, wallet).vaultSigns, false);
  });
});

describe('importProblem', () => {
  const problem = (payer: PublicKey) =>
    importProblem(reviewImport(message(payer, [transfer(payer)]), vault, wallet));

  it('refuses a message that the vault does not sign', () => {
    assert.match(problem(key()) ?? '', /selected vault does not sign/);
  });

  it('refuses it too when only the connected wallet signs', () => {
    assert.match(problem(wallet) ?? '', /selected vault does not sign/);
  });

  it('accepts a message that the vault signs', () => {
    assert.equal(problem(vault), null);
  });
});

describe('storedMessage', () => {
  it('has the instructions and signers that the proposal will store', () => {
    const ix = transfer(wallet);
    const stored = storedMessage(message(vault, [ix]), vault);
    const keyAt = (index: number) => new PublicKey(stored.accountKeys[index]).toBase58();

    assert.equal(stored.numSigners, 2);
    assert.deepEqual([keyAt(0), keyAt(1)], [vault.toBase58(), wallet.toBase58()]);
    assert.equal(stored.instructions.length, 1);
    const [only] = stored.instructions;
    assert.equal(keyAt(only.programIdIndex), SystemProgram.programId.toBase58());
    assert.deepEqual(
      Array.from(only.accountIndexes, keyAt),
      ix.keys.map(({ pubkey }) => pubkey.toBase58())
    );
    assert.deepEqual(Buffer.from(only.data), ix.data);
  });
});

const token = (mint: PublicKey, owner: PublicKey, amount: bigint, program = TOKEN_PROGRAM_ID) => {
  const data = Buffer.alloc(AccountLayout.span);
  AccountLayout.encode(
    {
      mint,
      owner,
      amount,
      delegateOption: 0,
      delegate: PublicKey.default,
      state: AccountState.Initialized,
      isNativeOption: 0,
      isNative: 0n,
      delegatedAmount: 0n,
      closeAuthorityOption: 0,
      closeAuthority: PublicKey.default,
    },
    data
  );
  return { owner: program, lamports: 2_039_280, data };
};

describe('balanceChanges', () => {
  it('lists native balances that go up or down and skips the rest', () => {
    const [a, b, c] = [key(), key(), key()].map(String);
    const wallet = (lamports: number) => ({
      owner: SystemProgram.programId,
      lamports,
      data: Buffer.alloc(0),
    });
    assert.deepEqual(
      balanceChanges([a, b, c], [wallet(10), null, wallet(5)], [wallet(3), wallet(7), wallet(5)]),
      [
        { address: a, lamports: -7n },
        { address: b, lamports: 7n },
      ]
    );
  });

  it('lists token amounts with their mint and owner', () => {
    const [mint, owner, address] = [key(), key(), String(key())];
    for (const program of [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID]) {
      assert.deepEqual(
        balanceChanges(
          [address],
          [token(mint, owner, 9n, program)],
          [token(mint, owner, 2n, program)]
        ),
        [
          {
            address,
            lamports: 0n,
            token: { mint: String(mint), owner: String(owner), amount: -7n },
          },
        ]
      );
    }
  });

  it('counts the whole amount when a token account is created or closed', () => {
    const [mint, owner, address] = [key(), key(), String(key())];
    const account = token(mint, owner, 9n);
    assert.equal(balanceChanges([address], [null], [account])[0].token?.amount, 9n);
    assert.equal(balanceChanges([address], [account], [null])[0].token?.amount, -9n);
  });

  it('reports a new owner of a token account even when the amount stays', () => {
    const [mint, before, after, address] = [key(), key(), key(), String(key())];
    const [change] = balanceChanges([address], [token(mint, before, 9n)], [token(mint, after, 9n)]);
    assert.equal(change.newOwner, String(after));
    assert.equal(change.token?.amount, 0n);
  });

  it('reports a new program that owns an account', () => {
    const [program, address] = [key(), String(key())];
    const info = (owner: PublicKey) => ({ owner, lamports: 5, data: Buffer.alloc(0) });
    assert.deepEqual(balanceChanges([address], [info(SystemProgram.programId)], [info(program)]), [
      { address, lamports: 0n, newOwner: String(program) },
    ]);
  });
});
