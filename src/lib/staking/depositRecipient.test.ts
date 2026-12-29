import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  AccountLayout,
  AuthorityType,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createCloseAccountInstruction,
  createSetAuthorityInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import { Keypair, PublicKey, SystemProgram, TransactionInstruction } from '@solana/web3.js';
import { depositRecipient, readTokenAccount } from './depositRecipient.ts';

const key = () => Keypair.generate().publicKey;
const mint = key();
const vault = key();
const attacker = key();
const vaultAta = getAssociatedTokenAddressSync(mint, vault, true);
const planted = key();

/** The shape the decoder hands to summaries. */
const decoded = (ix: TransactionInstruction, instructionName: string) =>
  ({
    programId: ix.programId.toBase58(),
    instructionName,
    accounts: ix.keys.map((k) => ({ ...k, pubkey: k.pubkey.toBase58() })),
    args: {},
  }) as any;

const create = (ata: PublicKey, owner: PublicKey) =>
  decoded(
    createAssociatedTokenAccountIdempotentInstruction(vault, ata, owner, mint),
    'Create Idempotent'
  );

const accountInfo = (owner: PublicKey, closeAuthority?: PublicKey) => {
  const data = Buffer.alloc(AccountLayout.span);
  AccountLayout.encode(
    {
      mint,
      owner,
      amount: 0n,
      delegateOption: 0,
      delegate: PublicKey.default,
      state: 1,
      isNativeOption: 0,
      isNative: 0n,
      delegatedAmount: 0n,
      closeAuthorityOption: closeAuthority ? 1 : 0,
      closeAuthority: closeAuthority ?? PublicKey.default,
    },
    data
  );
  return { data, owner: TOKEN_PROGRAM_ID, lamports: 2_039_280, executable: false };
};

const check = (
  destination: PublicKey,
  account: ReturnType<typeof readTokenAccount> | undefined,
  priorInstructions: any[] = [],
  isFinal = false
) =>
  depositRecipient({
    destination: destination.toBase58(),
    payer: vault.toBase58(),
    poolMint: mint.toBase58(),
    tokenProgram: TOKEN_PROGRAM_ID.toBase58(),
    account,
    priorInstructions,
    isFinal,
  });

describe('readTokenAccount', () => {
  test('keeps missing, foreign and token accounts apart', () => {
    assert.equal(readTokenAccount(vaultAta.toBase58(), null), null);
    const system = {
      data: Buffer.alloc(0),
      owner: SystemProgram.programId,
      lamports: 1,
      executable: false,
    };
    assert.equal(readTokenAccount(vaultAta.toBase58(), system), null);
    // Allocated for the token program, but whoever initializes it still picks the owner.
    const allocated = { ...accountInfo(vault), data: Buffer.alloc(AccountLayout.span) };
    assert.equal(readTokenAccount(vaultAta.toBase58(), allocated), null);
    assert.equal(
      readTokenAccount(vaultAta.toBase58(), { ...accountInfo(vault), owner: key() }),
      'not-a-token-account'
    );
    assert.deepEqual(readTokenAccount(vaultAta.toBase58(), accountInfo(vault, attacker)), {
      owner: vault.toBase58(),
      closeAuthority: attacker.toBase58(),
    });
  });
});

describe('depositRecipient', () => {
  const read = (address: PublicKey, owner: PublicKey, closeAuthority?: PublicKey) =>
    readTokenAccount(address.toBase58(), accountInfo(owner, closeAuthority));

  test("the vault's own associated account is fine, with or without a create instruction", () => {
    for (const prior of [[], [create(vaultAta, vault)]]) {
      const r = check(vaultAta, read(vaultAta, vault), prior);
      assert.equal(r.owner, vault.toBase58());
      assert.equal(r.notice, null);
    }
  });

  test('a first deposit creates the account in the same proposal', () => {
    const r = check(vaultAta, null, [create(vaultAta, vault)]);
    assert.equal(r.owner, vault.toBase58());
    assert.equal(r.createdInProposal, true);
    assert.equal(r.notice, null);
  });

  test('an account created in the proposal for somebody else is red', () => {
    const ata = getAssociatedTokenAddressSync(mint, attacker, true);
    const r = check(ata, null, [create(ata, attacker)]);
    assert.equal(r.owner, attacker.toBase58());
    assert.equal(r.notice?.tone, 'red');
  });

  test('a create instruction whose wallet does not derive the address proves nothing', () => {
    const r = check(planted, null, [create(planted, vault)]);
    assert.equal(r.owner, null);
    assert.equal(r.notice?.tone, 'red');
  });

  test('an account owned by somebody else is red', () => {
    const ata = getAssociatedTokenAddressSync(mint, attacker, true);
    const r = check(ata, read(ata, attacker));
    assert.equal(r.owner, attacker.toBase58());
    assert.equal(r.notice?.tone, 'red');
  });

  test("a vault account that somebody else can close and recreate is red, a spare one isn't", () => {
    const swappable = check(planted, read(planted, vault, attacker));
    assert.equal(swappable.notice?.tone, 'red');
    assert.match(swappable.notice!.text, new RegExp(attacker.toBase58()));
    assert.equal(check(planted, read(planted, vault)).notice?.tone, 'amber');
    assert.equal(check(planted, read(planted, vault, vault)).notice?.tone, 'amber');
    // The associated account can only ever be created again for the vault.
    assert.equal(check(vaultAta, read(vaultAta, vault, attacker)).notice, null);
  });

  test('missing, unreadable and wrong accounts are red and name no owner', () => {
    for (const account of [null, undefined, 'not-a-token-account'] as const) {
      const r = check(planted, account);
      assert.equal(r.owner, null);
      assert.equal(r.notice?.tone, 'red');
    }
    assert.notEqual(check(planted, null).notice?.text, check(planted, undefined).notice?.text);
  });

  test("the vault's own associated account can be missing, but the deposit needs it", () => {
    const r = check(vaultAta, null);
    assert.equal(r.owner, vault.toBase58());
    assert.equal(r.createdInProposal, false);
    assert.equal(r.notice?.tone, 'amber');
  });

  test('a failed read is mentioned even when the proposal creates the account', () => {
    const r = check(vaultAta, undefined, [create(vaultAta, vault)]);
    assert.equal(r.owner, vault.toBase58());
    assert.equal(r.notice?.tone, 'amber');
  });

  test('an earlier instruction that hands the account over is red', () => {
    const handOver = decoded(
      createSetAuthorityInstruction(vaultAta, vault, AuthorityType.AccountOwner, attacker),
      'Setauthority'
    );
    const close = decoded(createCloseAccountInstruction(vaultAta, vault, vault), 'Closeaccount');
    const transfer = decoded(createTransferInstruction(vaultAta, planted, vault, 1), 'Transfer');
    for (const change of [handOver, close]) {
      const r = check(vaultAta, read(vaultAta, vault), [create(vaultAta, vault), change]);
      assert.equal(r.notice?.tone, 'red');
      // The create instruction checks the owner again, so one that follows settles it.
      const settled = check(vaultAta, read(vaultAta, vault), [change, create(vaultAta, vault)]);
      assert.equal(settled.notice, null);
    }
    assert.equal(check(vaultAta, read(vaultAta, vault), [transfer]).notice, null);
  });

  test('a create instruction for an account that changed hands would fail', () => {
    const r = check(vaultAta, read(vaultAta, attacker), [create(vaultAta, vault)]);
    assert.equal(r.owner, attacker.toBase58());
    assert.equal(r.notice?.tone, 'red');
  });

  test('a finished proposal gets facts, not warnings about what could still happen', () => {
    assert.equal(check(planted, read(planted, vault, attacker), [], true).notice, null);
    assert.equal(check(planted, null, [], true).notice?.tone, 'gray');
    assert.equal(check(planted, undefined, [], true).notice?.tone, 'amber');
    const ata = getAssociatedTokenAddressSync(mint, attacker, true);
    assert.equal(check(ata, read(ata, attacker), [], true).notice?.tone, 'amber');
  });

  test('uses the associated token program the SDK builds for', () => {
    assert.equal(create(vaultAta, vault).programId, ASSOCIATED_TOKEN_PROGRAM_ID.toBase58());
  });
});
