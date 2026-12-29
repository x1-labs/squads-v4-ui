import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCOUNT_SIZE,
  AccountLayout,
  AccountType,
  AuthorityType,
  ExtensionType,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createApproveInstruction,
  createAssociatedTokenAccountIdempotentInstruction,
  createAssociatedTokenAccountInstruction,
  createBurnInstruction,
  createCloseAccountInstruction,
  createHarvestWithheldTokensToMintInstruction,
  createMintToCheckedInstruction,
  createMintToInstruction,
  createRecoverNestedInstruction,
  createSetAuthorityInstruction,
  createTransferCheckedInstruction,
  createTransferCheckedWithFeeInstruction,
  createTransferInstruction,
  createWithdrawWithheldTokensFromAccountsInstruction,
  createWithdrawWithheldTokensFromMintInstruction,
  getAccountLen,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import {
  AddressLookupTableAccount,
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
} from '@solana/web3.js';
import type { AccountInfo, Connection } from '@solana/web3.js';
import * as multisig from '@sqds/multisig';
import type { LookupTable, VaultMessage } from './messageAccounts.ts';
import {
  confirmTokenPayments,
  loadDestinationsToApprove,
  readTokenPayments,
  tokenDestinations,
} from './tokenPayments.ts';
import type { TokenDestination, TokenPayment } from './tokenPayments.ts';

const key = () => Keypair.generate().publicKey;
const mint = key();
const vault = key();
const wallet = key();
const attacker = key();
const source = getAssociatedTokenAddressSync(mint, vault, true);
const walletAta = getAssociatedTokenAddressSync(mint, wallet, true);
// An address from a keypair somebody keeps, unlike an associated token account.
const planted = key();

/** The stored message, compiled by the SDK exactly as a proposal's create does it. */
function compile(
  instructions: TransactionInstruction[],
  addressLookupTableAccounts: AddressLookupTableAccount[] = []
): VaultMessage {
  const bytes = multisig.utils.transactionMessageToMultisigTransactionMessageBytes({
    message: new TransactionMessage({
      payerKey: vault,
      recentBlockhash: PublicKey.default.toBase58(),
      instructions,
    }) as any,
    addressLookupTableAccounts,
    vaultPda: vault,
  });
  return multisig.types.transactionMessageBeet.deserialize(Buffer.from(bytes))[0];
}

const table = (addresses: PublicKey[]) =>
  new AddressLookupTableAccount({
    key: key(),
    state: {
      deactivationSlot: 2n ** 64n - 1n,
      lastExtendedSlot: 0,
      lastExtendedSlotStartIndex: 0,
      addresses,
    },
  });

const pay = (to: PublicKey, program = TOKEN_PROGRAM_ID) =>
  createTransferInstruction(source, to, vault, 5n, [], program);
const createAta = () =>
  createAssociatedTokenAccountIdempotentInstruction(vault, walletAta, wallet, mint);

/** The destinations of one message without lookup tables, as addresses. */
const paidBy = (...instructions: TransactionInstruction[]) =>
  tokenDestinations([compile(instructions)], new Map())[0].map((d) => d.account);

describe('tokenDestinations', () => {
  test('finds the token account of every instruction that pays into one', () => {
    const [a, b, c, d, e, f, g, h] = Array.from({ length: 8 }, key);
    const paid = paidBy(
      pay(a),
      createTransferCheckedInstruction(source, mint, b, vault, 5n, 0),
      createTransferCheckedWithFeeInstruction(source, mint, c, vault, 5n, 0, 1n),
      createMintToInstruction(mint, d, vault, 5n),
      createMintToCheckedInstruction(mint, e, vault, 5n, 0, [], TOKEN_2022_PROGRAM_ID),
      createWithdrawWithheldTokensFromMintInstruction(mint, f, vault),
      createWithdrawWithheldTokensFromAccountsInstruction(mint, g, vault, [], [key()]),
      createRecoverNestedInstruction(key(), mint, h, source, mint, vault)
    );
    assert.deepEqual(
      paid,
      [a, b, c, d, e, f, g, h].map((k) => k.toBase58())
    );
  });

  test('ignores token instructions that pay into nothing, and other programs', () => {
    const unknown = new TransactionInstruction({
      programId: key(),
      keys: pay(planted).keys,
      data: pay(planted).data,
    });
    assert.deepEqual(
      paidBy(
        SystemProgram.transfer({ fromPubkey: vault, toPubkey: planted, lamports: 5 }),
        createApproveInstruction(source, planted, vault, 5n),
        createBurnInstruction(source, mint, vault, 5n),
        createSetAuthorityInstruction(source, vault, AuthorityType.CloseAccount, planted),
        createCloseAccountInstruction(source, planted, vault),
        unknown,
        // Same extension as TransferCheckedWithFee, but it moves fees to the mint.
        createHarvestWithheldTokensToMintInstruction(mint, [planted])
      ),
      []
    );
  });

  // The app shows only the name of these, so it cannot tell which account gets tokens.
  test('lists every writable account of a token instruction that it cannot read', () => {
    for (const tag of [27, 37, 42, 255]) {
      const unread = new TransactionInstruction({
        programId: TOKEN_2022_PROGRAM_ID,
        keys: pay(planted).keys,
        data: Buffer.from([tag, 7]),
      });
      const [found] = tokenDestinations([compile([unread])], new Map());
      assert.ok(found.some((d) => d.account === planted.toBase58()));
      assert.ok(found.every((d) => /cannot read/.test(d.problem!)));
    }
  });

  test('lists an account once per message, however often it is paid', () => {
    assert.deepEqual(paidBy(pay(planted), pay(planted)), [planted.toBase58()]);
  });

  test('finds a destination that comes from a lookup table', () => {
    const tables = [table([key(), planted])];
    const message = compile([pay(planted)], tables);
    assert.ok(!message.accountKeys.some((k) => k.equals(planted)));
    const loaded = new Map<string, LookupTable>(
      tables.map((t) => [t.key.toBase58(), { addresses: t.state.addresses }])
    );
    const [[found]] = tokenDestinations([message], loaded);
    assert.equal(found.account, planted.toBase58());
    assert.ok(found.address.equals(planted));
    assert.equal(found.problem, null);
  });

  test('keeps a destination whose lookup table could not be read', () => {
    const message = compile([pay(planted)], [table([planted])]);
    const [[found]] = tokenDestinations([message], new Map());
    assert.match(found.account, /^Unresolved/);
    assert.match(found.problem!, /was not loaded/);
  });

  // It could be a token program, so it must not pass as an instruction that pays nobody.
  test('lists an instruction whose program could not be read', () => {
    const program = key();
    const unknown = new TransactionInstruction({
      programId: program,
      keys: pay(planted).keys,
      data: pay(planted).data,
    });
    const message = compile([unknown], [table([program])]);
    const index = message.accountKeys.findIndex((k) => k.equals(program));
    // The SDK keeps programs in the message, but a proposer can write any message.
    const last = message.accountKeys.length;
    const lookup = { accountKey: key(), writableIndexes: [], readonlyIndexes: [0] };
    const fromTable = {
      ...message,
      addressTableLookups: [lookup],
      instructions: message.instructions.map((ix) => ({
        ...ix,
        programIdIndex: ix.programIdIndex === index ? last : ix.programIdIndex,
      })),
    };
    const [[found]] = tokenDestinations([fromTable], new Map());
    assert.match(found.problem!, /program of an instruction is not known/);
  });

  test('does not trust an account created for a wallet that could not be read', async () => {
    const unknownWallet = createAta();
    const message = compile([unknownWallet, pay(walletAta)], [table([wallet])]);
    const [[found]] = tokenDestinations([message], new Map());
    assert.equal(found.account, walletAta.toBase58());
    assert.equal(found.createdFor, null);
    assert.match(found.problem!, /for a wallet that is not known/);
    const [payment] = await readTokenPayments(chain().connection, [found]);
    assert.deepEqual([payment.owner, payment.settled], [null, false]);
  });

  describe('when an earlier instruction changes the owner', () => {
    const vaultAta = getAssociatedTokenAddressSync(mint, vault, true);
    const give = createSetAuthorityInstruction(
      vaultAta,
      vault,
      AuthorityType.AccountOwner,
      attacker
    );
    const recreate = createAssociatedTokenAccountIdempotentInstruction(
      vault,
      vaultAta,
      vault,
      mint
    );
    const problems = (...messages: TransactionInstruction[][]) =>
      tokenDestinations(
        messages.map((instructions) => compile(instructions)),
        new Map()
      ).map((found) => found.map((d) => d.problem));

    test('names the new owner, also from an earlier part of a batch', () => {
      const [[problem]] = problems([give, pay(vaultAta)]);
      assert.ok(problem?.includes(`gives this token account to ${attacker.toBase58()}`));
      assert.deepEqual(problems([give], [pay(vaultAta)]), [[], [problem]]);
    });

    test('does not trust an account that was closed', () => {
      const close = createCloseAccountInstruction(vaultAta, vault, vault);
      assert.match(problems([close, pay(vaultAta)])[0][0]!, /closes this token account/);
      assert.deepEqual(problems([close, recreate, pay(vaultAta)]), [[null]]);
    });

    test('does not trust a nested account that was emptied', () => {
      const recover = createRecoverNestedInstruction(vaultAta, mint, key(), source, mint, vault);
      assert.match(problems([recover, pay(vaultAta)])[0].at(-1)!, /closes this token account/);
    });

    // It could pass the vault's signature on to the token program.
    test('does not trust an account that another program may write to', () => {
      const call = (isWritable: boolean, programId = key()) =>
        new TransactionInstruction({
          programId,
          keys: [
            { pubkey: vault, isSigner: true, isWritable: true },
            { pubkey: vaultAta, isSigner: false, isWritable },
          ],
          data: Buffer.from([1]),
        });
      assert.match(problems([call(true), pay(vaultAta)])[0][0]!, /runs the program/);
      assert.match(problems([call(true)], [pay(vaultAta)])[1][0]!, /runs the program/);
      assert.deepEqual(problems([call(true), recreate, pay(vaultAta)]), [[null]]);
      assert.deepEqual(problems([call(true), pay(planted)]), [[null]]);
      assert.deepEqual(problems([call(false)], [pay(vaultAta)]), [[], [null]]);
      // The payment makes the account writable for every instruction of its message.
      assert.match(problems([call(false), pay(vaultAta)])[0][0]!, /runs the program/);
      assert.deepEqual(problems([call(true, SystemProgram.programId), pay(vaultAta)]), [[null]]);
    });

    test('lists an account that another program may write to and that could not be read', () => {
      const hidden = key();
      const call = new TransactionInstruction({
        programId: key(),
        keys: [{ pubkey: hidden, isSigner: false, isWritable: true }],
        data: Buffer.from([1]),
      });
      const [found] = tokenDestinations([compile([call], [table([hidden])])], new Map());
      assert.match(found[0].problem!, /was not loaded/);
    });

    test('keeps a payment before the change apart from one after it', () => {
      const [[before, after]] = problems([pay(vaultAta), give, pay(vaultAta)]);
      assert.equal(before, null);
      assert.match(after!, /gives this token account/);
    });

    test('says nothing for a change after the payment, or of another account', () => {
      assert.deepEqual(problems([pay(vaultAta), give]), [[null]]);
      assert.deepEqual(problems([give, pay(planted)]), [[null]]);
    });

    test('never settles the payment, although the chain still shows the old owner', async () => {
      const { connection } = chain([[vaultAta, tokenAccount(vault)]]);
      const parts = tokenDestinations([compile([pay(vaultAta), give, pay(vaultAta)])], new Map());
      const payments = await readTokenPayments(connection, parts.flat());
      assert.deepEqual(
        payments.map((p) => [p.owner, p.settled]),
        [
          [vault.toBase58(), true],
          [null, false],
        ]
      );
    });
  });

  describe('createdFor', () => {
    const createdFor = (...messages: TransactionInstruction[][]) =>
      tokenDestinations(
        messages.map((instructions) => compile(instructions)),
        new Map()
      ).map((found) => found.map((d) => d.createdFor));

    test('names the wallet when an earlier instruction creates the account', () => {
      assert.deepEqual(createdFor([createAta(), pay(walletAta)]), [[wallet.toBase58()]]);
      const strict = createAssociatedTokenAccountInstruction(vault, walletAta, wallet, mint);
      assert.deepEqual(createdFor([strict, pay(walletAta)]), [[wallet.toBase58()]]);
    });

    test('names the wallet when an earlier part of a batch creates the account', () => {
      assert.deepEqual(createdFor([createAta()], [pay(walletAta), pay(planted)]), [
        [],
        [wallet.toBase58(), null],
      ]);
    });

    test('is null when the account is only created later', () => {
      assert.deepEqual(createdFor([pay(walletAta), createAta()]), [[null]]);
      assert.deepEqual(createdFor([pay(walletAta)], [createAta()]), [[null], []]);
    });
  });
});

interface AccountOptions {
  closeAuthority?: PublicKey;
  native?: boolean;
  immutableOwner?: boolean;
  program?: PublicKey;
}

const tokenAccount = (owner: PublicKey, options: AccountOptions = {}): AccountInfo<Buffer> => {
  const { closeAuthority, native, immutableOwner, program = TOKEN_PROGRAM_ID } = options;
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
      state: 1,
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

/** A chain with these accounts. `accounts` can change later, and `reads` counts the calls. */
function chain(entries: [PublicKey, AccountInfo<Buffer>][] = []) {
  const accounts = new Map(entries.map(([address, info]) => [address.toBase58(), info]));
  const state = { accounts, reads: 0, connection: null as unknown as Connection };
  const getAccountInfo = async (address: PublicKey) => accounts.get(address.toBase58()) ?? null;
  state.connection = {
    getAccountInfo,
    getMultipleAccountsInfo: (addresses: PublicKey[]) => {
      state.reads++;
      return Promise.all(addresses.map(getAccountInfo));
    },
  } as unknown as Connection;
  return state;
}

const deadRpc = {
  getMultipleAccountsInfo: async () => {
    throw new Error('429 Too Many Requests');
  },
} as unknown as Connection;

const destination = (
  address: PublicKey,
  createdFor: PublicKey | null = null
): TokenDestination => ({
  account: address.toBase58(),
  address,
  createdFor: createdFor?.toBase58() ?? null,
  problem: null,
});

describe('readTokenPayments', () => {
  const read = async (
    address: PublicKey,
    info: AccountInfo<Buffer> | null,
    createdFor: PublicKey | null = null
  ) => {
    const { connection } = chain(info ? [[address, info]] : []);
    const [payment] = await readTokenPayments(connection, [destination(address, createdFor)]);
    assert.equal(payment.account, address.toBase58());
    return [payment.owner, payment.settled];
  };

  test("settles an owner's associated token account, for both token programs", async () => {
    assert.deepEqual(await read(walletAta, tokenAccount(wallet)), [wallet.toBase58(), true]);
    const program = TOKEN_2022_PROGRAM_ID;
    const ata2022 = getAssociatedTokenAddressSync(mint, wallet, true, program);
    assert.deepEqual(await read(ata2022, tokenAccount(wallet, { program, immutableOwner: true })), [
      wallet.toBase58(),
      true,
    ]);
  });

  // Whoever swaps the account picks its new shape, so no shape may make it settled.
  test('never settles an account at another address, whatever its shape', async () => {
    const shapes: AccountOptions[] = [
      {},
      { closeAuthority: attacker },
      { native: true },
      { immutableOwner: true, program: TOKEN_2022_PROGRAM_ID },
    ];
    for (const shape of shapes) {
      assert.deepEqual(await read(planted, tokenAccount(wallet, shape)), [
        wallet.toBase58(),
        false,
      ]);
    }
  });

  test('does not settle an associated token account that was given to somebody else', async () => {
    assert.deepEqual(await read(walletAta, tokenAccount(attacker)), [attacker.toBase58(), false]);
  });

  test('settles a missing account only when the transaction creates it', async () => {
    assert.deepEqual(await read(walletAta, null, wallet), [wallet.toBase58(), true]);
    assert.deepEqual(await read(walletAta, null), [null, false]);
  });

  test('goes by the owner on chain once the account exists', async () => {
    assert.deepEqual(await read(walletAta, tokenAccount(attacker), wallet), [
      attacker.toBase58(),
      false,
    ]);
  });

  test('reports no owner for what is not a token account', async () => {
    const other = { data: Buffer.alloc(8), owner: key(), lamports: 1, executable: false };
    assert.deepEqual(await read(planted, other), [null, false]);
    assert.deepEqual(await read(walletAta, other, wallet), [null, false]);
    // Only lamports, which anyone can send to an address.
    const funded = { ...other, data: Buffer.alloc(0), owner: SystemProgram.programId };
    assert.deepEqual(await read(planted, funded), [null, false]);
  });

  test('keeps the order, also around an address that could not be read', async () => {
    const { connection } = chain([
      [walletAta, tokenAccount(wallet)],
      [planted, tokenAccount(attacker)],
    ]);
    const problem = 'The table could not be read.';
    const unresolved = { ...destination(key()), account: 'Unresolved', problem };
    assert.deepEqual(
      await readTokenPayments(connection, [
        destination(planted),
        unresolved,
        destination(walletAta),
      ]),
      [
        { account: planted.toBase58(), owner: attacker.toBase58(), problem: null, settled: false },
        { account: 'Unresolved', owner: null, problem, settled: false },
        { account: walletAta.toBase58(), owner: wallet.toBase58(), problem: null, settled: true },
      ]
    );
  });

  test('lists an account once when several parts of a batch pay into it', async () => {
    const { connection } = chain([[planted, tokenAccount(wallet)]]);
    const payments = await readTokenPayments(connection, [
      destination(planted),
      destination(planted),
    ]);
    assert.equal(payments.length, 1);
  });

  test('fails when the accounts cannot be read', async () => {
    await assert.rejects(readTokenPayments(deadRpc, [destination(walletAta)]), /was not sent.*429/);
  });

  test('reads nothing when no tokens are paid', async () => {
    const state = chain();
    assert.deepEqual(await readTokenPayments(state.connection, []), []);
    assert.equal(state.reads, 0);
  });
});

describe('confirmTokenPayments', () => {
  /** Answers yes, and records the owner in each question. */
  const recorder = (onAsk: () => void = () => {}) => {
    const asked: (string | null)[][] = [];
    const ask = async (payments: TokenPayment[]) => {
      asked.push(payments.map((p) => p.owner));
      onAsk();
      return true;
    };
    return { asked, ask };
  };

  test('asks nothing when every account is settled', async () => {
    const { connection } = chain([[walletAta, tokenAccount(wallet)]]);
    const { asked, ask } = recorder();
    await confirmTokenPayments(connection, [destination(walletAta)], ask);
    assert.deepEqual(asked, []);
  });

  test('asks once, and only about what is not settled', async () => {
    const { connection } = chain([
      [walletAta, tokenAccount(wallet)],
      [planted, tokenAccount(attacker)],
    ]);
    const { asked, ask } = recorder();
    await confirmTokenPayments(connection, [destination(walletAta), destination(planted)], ask);
    assert.deepEqual(asked, [[attacker.toBase58()]]);
  });

  test('stops when the member does not continue', async () => {
    const { connection } = chain([[planted, tokenAccount(wallet)]]);
    await assert.rejects(
      confirmTokenPayments(connection, [destination(planted)], async () => false),
      /was not sent/
    );
  });

  test('stops without a question when the owners cannot be read', async () => {
    const { asked, ask } = recorder();
    await assert.rejects(
      confirmTokenPayments(deadRpc, [destination(planted)], ask),
      /was not sent/
    );
    assert.deepEqual(asked, []);
  });

  test('asks again when the owner changes while the question is open', async () => {
    const { connection, accounts } = chain([[planted, tokenAccount(wallet)]]);
    const { asked, ask } = recorder(() => accounts.set(planted.toBase58(), tokenAccount(attacker)));
    await confirmTokenPayments(connection, [destination(planted)], ask);
    assert.deepEqual(asked, [[wallet.toBase58()], [attacker.toBase58()]]);
  });

  test('keeps an answer for the next call, but only for the same owner', async () => {
    const { connection, accounts } = chain([[planted, tokenAccount(wallet)]]);
    const { asked, ask } = recorder();
    const accepted = new Set<string>();
    const confirm = () => confirmTokenPayments(connection, [destination(planted)], ask, accepted);

    await confirm();
    await confirm();
    assert.deepEqual(asked, [[wallet.toBase58()]]);

    accounts.set(planted.toBase58(), tokenAccount(attacker));
    await confirm();
    assert.deepEqual(asked, [[wallet.toBase58()], [attacker.toBase58()]]);
  });
});

describe('loadDestinationsToApprove', () => {
  const programId = multisig.PROGRAM_ID;
  const target = (connection: Connection) => ({
    connection,
    multisigPda: vault,
    transactionIndex: 7,
    programId,
  });

  test('fails when the transaction does not exist', async () => {
    await assert.rejects(loadDestinationsToApprove(target(chain().connection)), /no longer exists/);
  });
});
