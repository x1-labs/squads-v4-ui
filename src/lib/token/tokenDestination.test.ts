import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCOUNT_SIZE,
  AccountLayout,
  AccountType,
  AuthorityType,
  ExtensionType,
  MintLayout,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createAssociatedTokenAccountInstruction,
  createCloseAccountInstruction,
  createInitializeAccount3Instruction,
  createInitializeAccountInstruction,
  createSetAuthorityInstruction,
  createTransferInstruction,
  getAccountLen,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import { Keypair, PublicKey, SystemProgram, TransactionInstruction } from '@solana/web3.js';
import {
  checkDestination,
  isCreatedEarlier,
  readMint,
  readTokenAccount,
  transferMint,
  type TokenAccountRead,
} from './tokenDestination.ts';

const key = () => Keypair.generate().publicKey;
const mint = key();
const vault = key();
const wallet = key();
const attacker = key();
const walletAta = getAssociatedTokenAddressSync(mint, wallet, true);
// An address from a keypair somebody keeps, unlike an associated token account.
const planted = key();

/** The shape the decoder hands to summaries. */
const decoded = (
  ix: TransactionInstruction,
  instructionName: string,
  args: Record<string, unknown> = {}
) =>
  ({
    programId: ix.programId.toBase58(),
    instructionName,
    accounts: ix.keys.map((k) => ({ ...k, pubkey: k.pubkey.toBase58() })),
    args,
  }) as any;

const create = (ata: PublicKey, owner: PublicKey, program = TOKEN_PROGRAM_ID) =>
  decoded(
    createAssociatedTokenAccountIdempotentInstruction(vault, ata, owner, mint, program),
    'Create Idempotent'
  );

interface AccountOptions {
  closeAuthority?: PublicKey;
  native?: boolean;
  frozen?: boolean;
  immutableOwner?: boolean;
  program?: PublicKey;
}

const accountInfo = (owner: PublicKey, options: AccountOptions = {}) => {
  const { closeAuthority, native, frozen, immutableOwner, program = TOKEN_PROGRAM_ID } = options;
  const data = Buffer.alloc(
    immutableOwner ? getAccountLen([ExtensionType.ImmutableOwner]) : ACCOUNT_SIZE
  );
  AccountLayout.encode(
    {
      mint,
      owner,
      amount: 0n,
      delegateOption: 0,
      delegate: PublicKey.default,
      state: frozen ? 2 : 1,
      isNativeOption: native ? 1 : 0,
      isNative: native ? 2_039_280n : 0n,
      delegatedAmount: 0n,
      closeAuthorityOption: closeAuthority ? 1 : 0,
      closeAuthority: closeAuthority ?? PublicKey.default,
    },
    data
  );
  if (immutableOwner) {
    data.writeUInt8(AccountType.Account, ACCOUNT_SIZE);
    data.writeUInt16LE(ExtensionType.ImmutableOwner, ACCOUNT_SIZE + 1);
  }
  return { data, owner: program, lamports: 2_039_280, executable: false };
};

const read = (address: PublicKey, owner: PublicKey, options?: AccountOptions) =>
  readTokenAccount(address.toBase58(), accountInfo(owner, options));

const check = (
  address: PublicKey,
  account: TokenAccountRead | undefined,
  options: { prior?: any[]; isFinal?: boolean; program?: PublicKey } = {}
) =>
  checkDestination({
    address: address.toBase58(),
    tokenProgram: (options.program ?? TOKEN_PROGRAM_ID).toBase58(),
    account,
    priorInstructions: options.prior,
    isFinal: options.isFinal ?? false,
  });

const tones = (result: ReturnType<typeof check>) => result.notices.map((n) => n.tone);

describe('readTokenAccount', () => {
  test('reads owner, mint and what can happen to the account', () => {
    const state = read(planted, wallet, { closeAuthority: attacker, frozen: true });
    assert.deepEqual(state, {
      mint: mint.toBase58(),
      owner: wallet.toBase58(),
      closeAuthority: attacker.toBase58(),
      frozen: true,
      isNative: false,
      immutableOwner: false,
    });
  });

  test('reads the immutable owner extension of a Token-2022 account', () => {
    const state = read(planted, wallet, { immutableOwner: true, program: TOKEN_2022_PROGRAM_ID });
    assert.ok(state && state !== 'not-a-token-account');
    assert.equal(state.immutableOwner, true);
  });

  test('an account that is allocated but has no owner yet counts as missing', () => {
    const info = { ...accountInfo(wallet), data: Buffer.alloc(ACCOUNT_SIZE) };
    assert.equal(readTokenAccount(planted.toBase58(), info), null);
    const mintInfo = { ...info, data: Buffer.alloc(MintLayout.span) };
    assert.equal(readMint(mint.toBase58(), mintInfo), null);
  });

  test('keeps a missing account apart from one that is something else', () => {
    assert.equal(readTokenAccount(planted.toBase58(), null), null);
    const wallet = { owner: SystemProgram.programId, lamports: 1, executable: false };
    // Lamports sent to the address before the token account is created.
    assert.equal(readTokenAccount(planted.toBase58(), { ...wallet, data: Buffer.alloc(0) }), null);
    assert.equal(
      readTokenAccount(planted.toBase58(), { ...accountInfo(vault), owner: key() }),
      'not-a-token-account'
    );
    // A mint belongs to the token program too.
    const mintData = Buffer.alloc(MintLayout.span);
    assert.equal(
      readTokenAccount(planted.toBase58(), {
        ...wallet,
        owner: TOKEN_PROGRAM_ID,
        data: mintData,
      }),
      'not-a-token-account'
    );
  });
});

describe('readMint', () => {
  test('reads decimals, supply and mint authority', () => {
    const data = Buffer.alloc(MintLayout.span);
    MintLayout.encode(
      {
        mintAuthorityOption: 1,
        mintAuthority: vault,
        supply: 21_000_000n,
        decimals: 8,
        isInitialized: true,
        freezeAuthorityOption: 0,
        freezeAuthority: PublicKey.default,
      },
      data
    );
    const info = { data, owner: TOKEN_PROGRAM_ID, lamports: 1, executable: false };
    assert.deepEqual(readMint(mint.toBase58(), info), {
      owner: TOKEN_PROGRAM_ID.toBase58(),
      decimals: 8,
      supply: 21_000_000n,
      mintAuthority: vault.toBase58(),
    });
    assert.equal(readMint(mint.toBase58(), null), null);
    assert.equal(readMint(mint.toBase58(), accountInfo(wallet)), null);
  });
});

describe('checkDestination', () => {
  test("the owner's associated account needs no notice", () => {
    const result = check(walletAta, read(walletAta, wallet));
    assert.deepEqual(result, { owner: wallet.toBase58(), fromProposal: false, notices: [] });
  });

  test('derives the associated account with the token program of the instruction', () => {
    const program = TOKEN_2022_PROGRAM_ID;
    const ata = getAssociatedTokenAddressSync(mint, wallet, true, program);
    assert.deepEqual(tones(check(ata, read(ata, wallet, { program }), { program })), []);
    assert.deepEqual(tones(check(ata, read(ata, wallet, { program }))), ['amber']);
  });

  test('another account of the owner gets a caution', () => {
    assert.deepEqual(tones(check(planted, read(planted, wallet))), ['amber']);
    // Naming the owner itself as close authority changes nothing.
    const own = read(planted, wallet, { closeAuthority: wallet });
    assert.deepEqual(tones(check(planted, own)), ['amber']);
  });

  test('an account somebody else can close and create again is red', () => {
    const result = check(planted, read(planted, wallet, { closeAuthority: attacker }));
    assert.equal(result.owner, wallet.toBase58());
    assert.deepEqual(tones(result), ['red']);
    assert.match(result.notices[0].text, new RegExp(attacker.toBase58()));
  });

  test('a foreign close authority on the associated account is only a remark', () => {
    const result = check(walletAta, read(walletAta, wallet, { closeAuthority: attacker }));
    assert.deepEqual(tones(result), ['gray']);
  });

  test('ordinary wrapped native and immutable owner accounts raise no alarm', () => {
    assert.deepEqual(tones(check(planted, read(planted, wallet, { native: true }))), []);
    const program = TOKEN_2022_PROGRAM_ID;
    const immutable = read(planted, wallet, { immutableOwner: true, program });
    assert.deepEqual(tones(check(planted, immutable, { program })), []);
  });

  test('says when a wrapped native account can be emptied by its close authority', () => {
    for (const address of [walletAta, planted]) {
      const result = check(
        address,
        read(address, wallet, { native: true, closeAuthority: attacker })
      );
      assert.deepEqual(tones(result), ['amber']);
      assert.match(result.notices[0].text, /take what it holds/);
    }
  });

  test('a missing account, a failed read and a wrong account are told apart', () => {
    const missing = check(planted, null);
    const failed = check(planted, undefined);
    const wrong = check(planted, 'not-a-token-account');
    for (const result of [missing, failed, wrong]) {
      assert.equal(result.owner, null);
      assert.equal(result.notices.length, 1);
      assert.notEqual(result.notices[0].tone, 'gray');
    }
    assert.match(missing.notices[0].text, /does not exist yet/);
    assert.match(failed.notices[0].text, /Could not read/);
    assert.match(wrong.notices[0].text, /not a token account/);
  });

  test('an account the proposal creates shows the wallet it is created for', () => {
    const plain = decoded(
      createAssociatedTokenAccountInstruction(vault, walletAta, wallet, mint),
      'Create Associated Token Account'
    );
    for (const prior of [[create(walletAta, wallet)], [plain]]) {
      assert.deepEqual(check(walletAta, null, { prior }), {
        owner: wallet.toBase58(),
        fromProposal: true,
        notices: [],
      });
    }
  });

  test('a create instruction counts only if the wallet derives to the address', () => {
    const result = check(planted, null, { prior: [create(planted, wallet)] });
    assert.equal(result.owner, null);
    assert.deepEqual(tones(result), ['red']);
  });

  test('an account initialized in the proposal belongs to the owner it names', () => {
    const old = decoded(
      createInitializeAccountInstruction(planted, mint, wallet),
      'Initializeaccount'
    );
    const current = decoded(
      createInitializeAccount3Instruction(planted, mint, wallet),
      'Initializeaccount3',
      { owner: wallet.toBase58() }
    );
    for (const prior of [[old], [current]]) {
      const result = check(planted, null, { prior });
      assert.equal(result.owner, wallet.toBase58());
      assert.deepEqual(result.notices, []);
    }
    const unreadable = { ...current, args: {} };
    assert.deepEqual(tones(check(planted, null, { prior: [unreadable] })), ['red']);
  });

  test('a failed read is mentioned even when the proposal creates the account', () => {
    const result = check(walletAta, undefined, { prior: [create(walletAta, wallet)] });
    assert.equal(result.owner, wallet.toBase58());
    assert.equal(result.fromProposal, true);
    assert.deepEqual(tones(result), ['amber']);
  });

  test('an earlier instruction that can hand the account over is red', () => {
    const handOver = decoded(
      createSetAuthorityInstruction(walletAta, wallet, AuthorityType.AccountOwner, attacker),
      'Setauthority'
    );
    const close = decoded(createCloseAccountInstruction(walletAta, vault, wallet), 'Closeaccount');
    for (const change of [handOver, close]) {
      for (const prior of [[change], [create(walletAta, wallet), change]]) {
        assert.deepEqual(tones(check(walletAta, read(walletAta, wallet), { prior })), ['red']);
      }
      // The create instruction fails unless the wallet owns the account, so it settles this.
      const prior = [change, create(walletAta, wallet)];
      assert.deepEqual(tones(check(walletAta, read(walletAta, wallet), { prior })), []);
    }
    const transfer = decoded(createTransferInstruction(walletAta, planted, wallet, 1), 'Transfer');
    assert.deepEqual(tones(check(walletAta, read(walletAta, wallet), { prior: [transfer] })), []);
  });

  test('an associated account that changed hands shows its owner of today', () => {
    const result = check(walletAta, read(walletAta, attacker), {
      prior: [create(walletAta, wallet)],
    });
    assert.equal(result.owner, attacker.toBase58());
    assert.deepEqual(tones(result), ['red']);
  });

  test('a finished proposal gets no warnings about what could still happen', () => {
    const isFinal = true;
    const swappable = read(planted, wallet, { closeAuthority: attacker });
    assert.deepEqual(check(planted, swappable, { isFinal }).notices, []);
    assert.deepEqual(check(planted, read(planted, wallet), { isFinal }).notices, []);
    assert.deepEqual(tones(check(planted, null, { isFinal })), ['gray']);
    assert.deepEqual(tones(check(planted, undefined, { isFinal })), ['amber']);
    // Closed since, but the proposal still says whose account it was.
    const closed = check(walletAta, null, { isFinal, prior: [create(walletAta, wallet)] });
    assert.equal(closed.owner, wallet.toBase58());
    assert.equal(closed.fromProposal, true);
    assert.deepEqual(tones(closed), ['gray']);
  });
});

describe('isCreatedEarlier', () => {
  const handOver = decoded(
    createSetAuthorityInstruction(walletAta, wallet, AuthorityType.AccountOwner, attacker),
    'Setauthority'
  );
  const close = decoded(createCloseAccountInstruction(walletAta, vault, wallet), 'Closeaccount');
  const created = (prior: any[]) => isCreatedEarlier(walletAta.toBase58(), prior);

  test('holds even when the account is handed to somebody else afterwards', () => {
    assert.equal(created([create(walletAta, wallet)]), true);
    assert.equal(created([create(walletAta, wallet), handOver]), true);
  });

  test('does not hold for an account that is only changed, or closed again', () => {
    assert.equal(created([]), false);
    assert.equal(created([handOver]), false);
    assert.equal(created([create(walletAta, wallet), close]), false);
  });
});

describe('transferMint', () => {
  const source = getAssociatedTokenAddressSync(mint, vault, true);
  const input = (over: Partial<Parameters<typeof transferMint>[0]>) => ({
    source: source.toBase58(),
    destination: walletAta.toBase58(),
    sourceAccount: undefined,
    destinationAccount: undefined,
    ...over,
  });

  test('reads the token from the source account', () => {
    assert.equal(transferMint(input({ sourceAccount: read(source, vault) })), mint.toBase58());
  });

  test('falls back to the destination, which must hold the same token', () => {
    assert.equal(
      transferMint(input({ sourceAccount: null, destinationAccount: read(walletAta, wallet) })),
      mint.toBase58()
    );
  });

  test('knows the token of an account the proposal creates', () => {
    const priorInstructions = [create(source, vault)];
    assert.equal(transferMint(input({ priorInstructions })), mint.toBase58());
  });

  test('stays unknown when nothing says which token it is', () => {
    assert.equal(transferMint(input({})), null);
    assert.equal(
      transferMint(input({ sourceAccount: null, destinationAccount: 'not-a-token-account' })),
      null
    );
  });

  test('does not trust today’s account when the proposal closes it first', () => {
    const close = decoded(createCloseAccountInstruction(source, vault, vault), 'Closeaccount');
    assert.equal(
      transferMint(input({ sourceAccount: read(source, vault), priorInstructions: [close] })),
      null
    );
  });
});
