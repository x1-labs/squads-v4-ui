import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Keypair,
  PublicKey,
  StakeInstruction,
  StakeProgram,
  SystemInstruction,
  SystemProgram,
  SYSVAR_CLOCK_PUBKEY,
  SYSVAR_STAKE_HISTORY_PUBKEY,
} from '@solana/web3.js';
import type { Connection } from '@solana/web3.js';
import { getStakeActivation } from '@anza-xyz/solana-rpc-get-stake-activation';
import {
  canVaultWithdraw,
  createStakeAccountWithSeedInstructions,
  getCompatibleMergeAccounts,
  getStakeAccountsForVault,
  getStakeOnlyAccounts,
} from './validatorStakeUtils.ts';

const U64_MAX = '18446744073709551615';
const XNT = 1_000_000_000;
const RESERVE = 2_282_880;
const EPOCH = 100;
const NOW = 1_798_179_390;

const VAULT = Keypair.generate().publicKey;
const OTHER = Keypair.generate().publicKey;
const VOTE = Keypair.generate().publicKey.toBase58();

interface FakeStake {
  pubkey: PublicKey;
  lamports: number;
  parsed: any;
}

function stakeAccount(options: {
  staker?: PublicKey;
  withdrawer?: PublicKey;
  lockup?: { unixTimestamp: number; epoch: number; custodian: string };
  stake?: number;
  activationEpoch?: string;
  deactivationEpoch?: string;
  extra?: number;
}): FakeStake {
  const delegated = options.activationEpoch !== undefined;
  const stake = options.stake ?? 5 * XNT;
  return {
    pubkey: Keypair.generate().publicKey,
    lamports: stake + RESERVE + (options.extra ?? 0),
    parsed: {
      type: delegated ? 'delegated' : 'initialized',
      info: {
        meta: {
          rentExemptReserve: String(RESERVE),
          authorized: {
            staker: (options.staker ?? VAULT).toBase58(),
            withdrawer: (options.withdrawer ?? VAULT).toBase58(),
          },
          lockup: options.lockup ?? {
            unixTimestamp: 0,
            epoch: 0,
            custodian: PublicKey.default.toBase58(),
          },
        },
        stake: delegated
          ? {
              creditsObserved: 1,
              delegation: {
                voter: VOTE,
                stake: String(stake),
                activationEpoch: options.activationEpoch,
                deactivationEpoch: options.deactivationEpoch ?? U64_MAX,
              },
            }
          : null,
      },
    },
  };
}

// The cluster warms up 9% of its effective stake for each epoch: 9 XNT here.
const HISTORY = [99, 98, 97].map((epoch) => ({
  epoch,
  stakeHistory: { effective: 100 * XNT, activating: 20 * XNT, deactivating: 20 * XNT },
}));

/** Serves the reads that the stake list makes, and counts them. */
function fakeConnection(accounts: FakeStake[], fail: Record<string, boolean> = {}) {
  const calls: Record<string, number> = {};
  const count = (name: string) => {
    calls[name] = (calls[name] ?? 0) + 1;
    if (fail[name]) throw new Error(`429 Too Many Requests: ${name}`);
  };
  const read = (key: PublicKey) => {
    if (key.equals(SYSVAR_STAKE_HISTORY_PUBKEY)) {
      return { lamports: 1, data: { parsed: { type: 'stakeHistory', info: HISTORY } } };
    }
    if (key.equals(SYSVAR_CLOCK_PUBKEY)) {
      const info = { epoch: EPOCH, unixTimestamp: NOW, slot: 1 };
      return { lamports: 1, data: { parsed: { type: 'clock', info } } };
    }
    const found = accounts.find((a) => a.pubkey.equals(key));
    return found ? { lamports: found.lamports, data: { parsed: found.parsed } } : null;
  };
  const connection = {
    rpcEndpoint: 'http://rpc.test',
    getEpochInfo: async () => {
      count('getEpochInfo');
      return { epoch: EPOCH };
    },
    getParsedAccountInfo: async (key: PublicKey) => {
      count('getParsedAccountInfo');
      return { value: read(key) };
    },
    getMultipleParsedAccounts: async (keys: PublicKey[]) => {
      count('getMultipleParsedAccounts');
      return { value: keys.map(read) };
    },
    getParsedProgramAccounts: async (_program: PublicKey, config: any) => {
      count('getParsedProgramAccounts');
      const field: Record<number, string> = { 12: 'staker', 44: 'withdrawer' };
      return accounts
        .filter((a) =>
          config.filters.every(
            ({ memcmp }: any) =>
              a.parsed.info.meta.authorized[field[memcmp.offset]] === memcmp.bytes
          )
        )
        .map((a) => ({
          pubkey: a.pubkey,
          account: { lamports: a.lamports, data: { parsed: structuredClone(a.parsed) } },
        }));
    },
    getProgramAccounts: async (_program: PublicKey, config: any) => {
      count('getProgramAccounts');
      assert.deepEqual(config.dataSlice, { offset: 44, length: 32 });
      const [{ memcmp }] = config.filters;
      return accounts
        .filter((a) => a.parsed.info.meta.authorized.staker === memcmp.bytes)
        .map((a) => ({
          pubkey: a.pubkey,
          account: {
            lamports: a.lamports,
            data: new PublicKey(a.parsed.info.meta.authorized.withdrawer).toBuffer(),
          },
        }));
    },
  };
  return { connection: connection as unknown as Connection, calls };
}

const realFetch = globalThis.fetch;
const realError = console.error;
/** Exact balances for the raw reads, by address. Other accounts are reported as missing. */
let exactLamports: Map<string, string>;
let rawReads: string[][];

beforeEach(() => {
  exactLamports = new Map();
  rawReads = [];
  console.error = () => {};
  globalThis.fetch = (async (_url: string, init: { body: string }) => {
    const { params } = JSON.parse(init.body);
    rawReads.push(params[0]);
    const value = params[0].map((address: string) => {
      const lamports = exactLamports.get(address);
      return lamports ? `{"data":["","base64"],"lamports":${lamports}}` : 'null';
    });
    return { ok: true, text: async () => `{"result":{"value":[${value.join(',')}]}}` };
  }) as unknown as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  console.error = realError;
});

async function only(account: FakeStake) {
  const { connection } = fakeConnection([account]);
  const list = await getStakeAccountsForVault(connection, VAULT);
  assert.equal(list.length, 1);
  const { state, activeStake, inactiveStake, activationEpoch, deactivationEpoch } = list[0];
  return { state, activeStake, inactiveStake, activationEpoch, deactivationEpoch };
}

describe('stake activation state', () => {
  test('genesis stake that is not deactivated is active from epoch 0', async () => {
    assert.deepEqual(await only(stakeAccount({ activationEpoch: U64_MAX, extra: 2 * XNT })), {
      state: 'active',
      activeStake: 5,
      inactiveStake: 2,
      activationEpoch: 0,
      deactivationEpoch: undefined,
    });
  });

  for (const deactivationEpoch of [EPOCH, EPOCH + 1]) {
    test(`genesis stake is deactivating in epoch ${EPOCH} when it ends in ${deactivationEpoch}`, async () => {
      const account = stakeAccount({
        activationEpoch: U64_MAX,
        deactivationEpoch: String(deactivationEpoch),
      });
      assert.deepEqual(await only(account), {
        state: 'deactivating',
        activeStake: 5,
        inactiveStake: 0,
        activationEpoch: undefined,
        deactivationEpoch,
      });
    });
  }

  test('genesis stake is inactive after its deactivation epoch', async () => {
    const account = stakeAccount({ activationEpoch: U64_MAX, deactivationEpoch: '99' });
    assert.deepEqual(await only(account), {
      state: 'inactive',
      activeStake: 0,
      inactiveStake: 5,
      activationEpoch: undefined,
      deactivationEpoch: 99,
    });
  });

  test('active and inactive amounts keep their decimals', async () => {
    const account = stakeAccount({
      activationEpoch: U64_MAX,
      stake: 1.2 * XNT,
      extra: 0.345678901 * XNT,
    });
    const { activeStake, inactiveStake } = await only(account);
    assert.equal(activeStake, 1.2);
    assert.equal(inactiveStake, 0.345678901);
  });

  test('the inactive amount is not negative when the stored reserve is too high', async () => {
    for (const activationEpoch of ['10', U64_MAX]) {
      const account = stakeAccount({ activationEpoch, extra: -0.001 * XNT });
      const { activeStake, inactiveStake } = await only(account);
      assert.equal(activeStake, 5);
      assert.equal(inactiveStake, 0);
    }
  });

  test('stake without a delegation is inactive', async () => {
    assert.deepEqual(await only(stakeAccount({})), {
      state: 'inactive',
      activeStake: undefined,
      inactiveStake: undefined,
      activationEpoch: undefined,
      deactivationEpoch: undefined,
    });
  });

  const normal: Array<[string, string, string, string]> = [
    ['active for a long time', '10', U64_MAX, 'active'],
    ['delegated in this epoch', '100', U64_MAX, 'activating'],
    ['partly warmed up', '99', U64_MAX, 'activating'],
    ['deactivated in this epoch', '10', '100', 'deactivating'],
    ['partly cooled down', '10', '99', 'deactivating'],
    ['cooled down', '10', '50', 'inactive'],
    ['deactivated in the epoch it was delegated', '99', '99', 'inactive'],
  ];
  for (const [name, activationEpoch, deactivationEpoch, state] of normal) {
    test(`normal stake: ${name}`, async () => {
      const account = stakeAccount({ activationEpoch, deactivationEpoch, stake: 40 * XNT });
      const { connection } = fakeConnection([account]);
      const expected = await getStakeActivation(connection as any, account.pubkey as any);
      assert.equal(expected.status, state);
      const actual = await only(account);
      assert.equal(actual.state, state);
      assert.equal(actual.activeStake, Number(expected.active) / XNT);
      assert.equal(actual.inactiveStake, Number(expected.inactive) / XNT);
    });
  }
});

describe('balances', () => {
  test('a balance above 2^53 lamports is exact', async () => {
    const account = stakeAccount({ activationEpoch: '10', stake: 20_000_000 * XNT });
    exactLamports.set(account.pubkey.toBase58(), '20000000002282881');
    const { connection } = fakeConnection([account]);
    const [info] = await getStakeAccountsForVault(connection, VAULT);
    assert.equal(info.balanceLamports, '20000000002282881');
  });
});

describe('stake that the vault owns', () => {
  const CUSTODIAN = Keypair.generate().publicKey.toBase58();

  test('leaves out accounts with another withdrawer', async () => {
    const own = stakeAccount({ activationEpoch: '10' });
    const planted = stakeAccount({ activationEpoch: '10', withdrawer: OTHER });
    const { connection } = fakeConnection([planted, own]);
    const list = await getStakeAccountsForVault(connection, VAULT);
    assert.deepEqual(
      list.map((a) => a.address),
      [own.pubkey.toBase58()]
    );
    assert.equal(list[0].withdrawer, VAULT.toBase58());
    assert.equal(canVaultWithdraw(list[0]), true);
  });

  test('reports a lockup only while it is in force on the chain clock', async () => {
    const lockups = [
      { unixTimestamp: NOW + 1, epoch: 0, custodian: CUSTODIAN },
      { unixTimestamp: 0, epoch: EPOCH + 1, custodian: CUSTODIAN },
      { unixTimestamp: NOW, epoch: EPOCH, custodian: CUSTODIAN },
      { unixTimestamp: 0, epoch: 0, custodian: CUSTODIAN },
    ];
    const { connection } = fakeConnection(
      lockups.map((lockup) => stakeAccount({ activationEpoch: '10', lockup }))
    );
    const list = await getStakeAccountsForVault(connection, VAULT);
    assert.deepEqual(
      list.map((a) => a.lockup),
      [lockups[0], lockups[1], undefined, undefined]
    );
    assert.deepEqual(list.map(canVaultWithdraw), [false, false, true, true]);
  });

  test('reports the lockup of an account without a delegation', async () => {
    const lockup = { unixTimestamp: 0, epoch: EPOCH + 1, custodian: CUSTODIAN };
    const { connection } = fakeConnection([stakeAccount({ lockup })]);
    const [info] = await getStakeAccountsForVault(connection, VAULT);
    assert.deepEqual(info.lockup, lockup);
  });

  test('never offers to merge stake that the vault cannot withdraw', async () => {
    const lockup = { unixTimestamp: 0, epoch: EPOCH + 1, custodian: CUSTODIAN };
    const { connection } = fakeConnection([
      stakeAccount({ activationEpoch: '10' }),
      stakeAccount({ activationEpoch: '10' }),
      stakeAccount({ activationEpoch: '10', lockup }),
      stakeAccount({ activationEpoch: '10', withdrawer: OTHER }),
    ]);
    const own = await getStakeAccountsForVault(connection, VAULT);
    const { accounts: stakeOnly } = await getStakeOnlyAccounts(connection, VAULT);
    const all = [...own, ...stakeOnly];
    assert.equal(all.length, 4);
    const [a, b, locked, planted] = all;
    assert.deepEqual(getCompatibleMergeAccounts(a, all), [b]);
    assert.deepEqual(getCompatibleMergeAccounts(locked, all), []);
    assert.deepEqual(getCompatibleMergeAccounts(planted, all), []);
  });
});

describe('reads', () => {
  test('the number of requests does not grow with the number of accounts', async () => {
    const accounts = Array.from({ length: 250 }, () => stakeAccount({ activationEpoch: '10' }));
    const { connection, calls } = fakeConnection(accounts);
    assert.equal((await getStakeAccountsForVault(connection, VAULT)).length, 250);
    assert.deepEqual(calls, { getParsedProgramAccounts: 1, getMultipleParsedAccounts: 1 });
    assert.deepEqual(rawReads, []);
  });

  test('exact balances are read only where a JS number can be wrong', async () => {
    const small = stakeAccount({ activationEpoch: '10' });
    const large = stakeAccount({ activationEpoch: '10', stake: 20_000_000 * XNT });
    const { connection } = fakeConnection([small, large]);
    const list = await getStakeAccountsForVault(connection, VAULT);
    assert.equal(list[0].balanceLamports, String(small.lamports));
    assert.deepEqual(rawReads, [[large.pubkey.toBase58()]]);
  });

  for (const method of ['getParsedProgramAccounts', 'getMultipleParsedAccounts']) {
    test(`a failed ${method} is an error, not an empty list`, async () => {
      const { connection } = fakeConnection([stakeAccount({})], { [method]: true });
      await assert.rejects(getStakeAccountsForVault(connection, VAULT), /429/);
    });
  }
});

describe('stake that the vault can only delegate', () => {
  test('lists only accounts with another withdrawer, the largest first', async () => {
    const small = stakeAccount({ activationEpoch: '10', withdrawer: OTHER, stake: XNT });
    const large = stakeAccount({ activationEpoch: '10', withdrawer: OTHER, stake: 9 * XNT });
    const own = stakeAccount({ activationEpoch: '10' });
    const { connection } = fakeConnection([small, own, large]);
    const { accounts, total } = await getStakeOnlyAccounts(connection, VAULT);
    assert.equal(total, 2);
    assert.deepEqual(
      accounts.map((a) => a.address),
      [large.pubkey.toBase58(), small.pubkey.toBase58()]
    );
    assert.equal(accounts[0].withdrawer, OTHER.toBase58());
    assert.equal(accounts[0].state, 'active');
    assert.equal(accounts.some(canVaultWithdraw), false);
  });

  test('loads the details of a limited number of accounts', async () => {
    const accounts = Array.from({ length: 300 }, () => stakeAccount({ withdrawer: OTHER }));
    const { connection, calls } = fakeConnection(accounts);
    const result = await getStakeOnlyAccounts(connection, VAULT);
    assert.equal(result.total, 300);
    assert.equal(result.accounts.length, 20);
    assert.deepEqual(calls, { getProgramAccounts: 1, getMultipleParsedAccounts: 1 });
  });

  test('a failed read is an error', async () => {
    const { connection } = fakeConnection([], { getProgramAccounts: true });
    await assert.rejects(getStakeOnlyAccounts(connection, VAULT), /429/);
  });
});

describe('createStakeAccountWithSeedInstructions', () => {
  test('funds, allocates and initializes the seeded account for the vault', async () => {
    const { instructions, stakeAccount: address } = await createStakeAccountWithSeedInstructions(
      VAULT,
      'stake-1',
      2 * XNT
    );
    assert.ok(
      address.equals(await PublicKey.createWithSeed(VAULT, 'stake-1', StakeProgram.programId))
    );
    assert.equal(instructions.length, 3);
    const [transfer, allocate, initialize] = instructions;

    // CreateAccountWithSeed fails when the address already holds lamports. These do not.
    assert.deepEqual(
      [transfer, allocate].map((ix) => SystemInstruction.decodeInstructionType(ix)),
      ['Transfer', 'AllocateWithSeed']
    );
    const paid = SystemInstruction.decodeTransfer(transfer);
    assert.ok(paid.fromPubkey.equals(VAULT));
    assert.ok(paid.toPubkey.equals(address));
    assert.equal(paid.lamports, BigInt(2 * XNT));

    const space = SystemInstruction.decodeAllocateWithSeed(allocate);
    assert.ok(allocate.programId.equals(SystemProgram.programId));
    assert.ok(space.accountPubkey.equals(address));
    assert.ok(space.basePubkey.equals(VAULT));
    assert.ok(space.programId.equals(StakeProgram.programId));
    assert.equal(space.seed, 'stake-1');
    assert.equal(space.space, 200);

    const init = StakeInstruction.decodeInitialize(initialize);
    assert.ok(init.stakePubkey.equals(address));
    assert.ok(init.authorized.staker.equals(VAULT));
    assert.ok(init.authorized.withdrawer.equals(VAULT));
    assert.equal(init.lockup?.epoch, 0);
    assert.equal(init.lockup?.unixTimestamp, 0);
  });

  test('rounds an amount that is not a whole number of lamports', async () => {
    // 8.2 * 1e9 is 8199999999.999999 as a JS number, and the u64 encoder throws on it.
    for (const amount of [8.2, 1.001, 16.1]) {
      const { instructions } = await createStakeAccountWithSeedInstructions(
        VAULT,
        's',
        amount * XNT
      );
      const { lamports } = SystemInstruction.decodeTransfer(instructions[0]);
      assert.equal(lamports, BigInt(Math.round(amount * 1000)) * 1_000_000n);
    }
  });

  test('keeps a bigint above 2^53 exact', async () => {
    const exact = 20_000_000_002_282_881n;
    const { instructions } = await createStakeAccountWithSeedInstructions(VAULT, 's', exact);
    assert.equal(SystemInstruction.decodeTransfer(instructions[0]).lamports, exact);
  });
});
