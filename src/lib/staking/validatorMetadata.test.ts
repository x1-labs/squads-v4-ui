import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Connection, Keypair, PublicKey, SystemProgram, VoteProgram } from '@solana/web3.js';
import { getValidatorMetadata, parseValidatorInfo } from './validatorMetadata.ts';

const VALIDATOR_INFO = 'Va1idator1nfo111111111111111111111111111111';
const key = () => Keypair.generate().publicKey;

/** A validator-info account as the RPC returns it with `jsonParsed`. */
function record(identity: string, configData: unknown, keys?: unknown) {
  return {
    type: 'validatorInfo',
    info: {
      configData,
      keys: keys ?? [
        { pubkey: VALIDATOR_INFO, signer: false },
        { pubkey: identity, signer: true },
      ],
    },
  };
}

type Fake = {
  owner?: PublicKey;
  records?: unknown[];
  failInfo?: boolean;
  failVote?: boolean;
};

let endpoints = 0;
function rpc(identity: PublicKey, fake: Fake, rpcEndpoint = `https://rpc-${endpoints++}.test`) {
  return {
    rpcEndpoint,
    getAccountInfo: async () => {
      if (fake.failVote) throw new Error('503');
      return {
        owner: fake.owner ?? VoteProgram.programId,
        data: Buffer.concat([Buffer.from([1, 0, 0, 0]), identity.toBuffer(), Buffer.alloc(64)]),
      };
    },
    getParsedProgramAccounts: async () => {
      if (fake.failInfo) throw new Error('503');
      return (fake.records ?? []).map((parsed) => ({ account: { data: { parsed } } }));
    },
  } as unknown as Connection;
}

describe('parseValidatorInfo', () => {
  const identity = key().toBase58();

  test('reads a record that the identity signed', () => {
    assert.deepEqual(
      parseValidatorInfo(
        record(identity, {
          name: ' Q #3 ',
          website: 'https://x1.xyz',
          details: 'hello',
          iconUrl: 'https://example.com/a.jpg',
          keybaseUsername: 'q3_node',
        }),
        identity
      ),
      {
        name: 'Q #3',
        website: 'https://x1.xyz/',
        details: 'hello',
        iconUrl: 'https://example.com/a.jpg',
        keybaseUsername: 'q3_node',
      }
    );
  });

  test('refuses a record that the identity did not sign', () => {
    const info = { key: VALIDATOR_INFO, name: 'Trusted' };
    const first = { pubkey: VALIDATOR_INFO, signer: false };
    for (const keys of [
      [first, { pubkey: identity, signer: false }],
      [first, { pubkey: identity }],
      [first, { pubkey: identity, signer: 'true' }],
      [first, { pubkey: key().toBase58(), signer: true }],
      [first, { pubkey: identity, signer: true }, { pubkey: key().toBase58(), signer: true }],
      [
        { pubkey: key().toBase58(), signer: false },
        { pubkey: identity, signer: true },
      ],
      [{ pubkey: identity, signer: true }],
      {},
      null,
    ]) {
      assert.equal(parseValidatorInfo(record(identity, info, keys ?? 'none'), identity), null);
    }
    assert.equal(parseValidatorInfo(null, identity), null);
    assert.equal(parseValidatorInfo(record(identity, 'text'), identity), null);
  });

  test('keeps a field only when it has the right type', () => {
    assert.deepEqual(
      parseValidatorInfo(
        record(identity, {
          name: { x: 1 },
          website: 'javascript:alert(1)',
          details: ['a'],
          iconUrl: 'http://127.0.0.1/a.png',
          keybaseUsername: '../evil',
        }),
        identity
      ),
      {
        name: undefined,
        website: undefined,
        details: undefined,
        iconUrl: undefined,
        keybaseUsername: undefined,
      }
    );
  });
});

describe('getValidatorMetadata', () => {
  const identity = key();
  const good = record(identity.toBase58(), { name: 'Good', iconUrl: 'https://example.com/a.png' });

  test('skips an unsigned record and uses the signed one', async () => {
    const fake = record(identity.toBase58(), { name: 'Fake' }, [
      { pubkey: VALIDATOR_INFO, signer: false },
      { pubkey: identity.toBase58(), signer: false },
    ]);
    const connection = rpc(identity, { records: [fake, good] });
    const metadata = await getValidatorMetadata(key().toBase58(), connection, false);
    assert.equal(metadata.name, 'Good');
    assert.equal(metadata.identity, identity.toBase58());
  });

  test('ignores an account that is not a vote account', async () => {
    const vote = key().toBase58();
    const connection = rpc(identity, { records: [good], owner: SystemProgram.programId });
    const metadata = await getValidatorMetadata(vote, connection, true);
    assert.equal(metadata.identity, undefined);
    assert.equal(metadata.avatarUrl, undefined);
    assert.equal(metadata.name, `Validator ${vote.slice(0, 4)}...${vote.slice(-4)}`);
  });

  test('gives an image URL only while images are on', async () => {
    const vote = key().toBase58();
    const connection = rpc(identity, { records: [good] });
    assert.equal((await getValidatorMetadata(vote, connection, false)).avatarUrl, undefined);
    assert.equal(
      (await getValidatorMetadata(vote, connection, true)).avatarUrl,
      'https://example.com/a.png'
    );
    assert.equal((await getValidatorMetadata(vote, connection, false)).avatarUrl, undefined);
  });

  test('falls back to the keybase picture', async () => {
    const connection = rpc(identity, {
      records: [record(identity.toBase58(), { keybaseUsername: 'q3_node' })],
    });
    const metadata = await getValidatorMetadata(key().toBase58(), connection, true);
    assert.equal(metadata.avatarUrl, 'https://keybase.io/q3_node/picture');
  });

  test('keeps the answers of two endpoints apart', async () => {
    const vote = key().toBase58();
    const hostile = record(identity.toBase58(), { name: 'Hostile' });
    const first = await getValidatorMetadata(vote, rpc(identity, { records: [hostile] }), false);
    const second = await getValidatorMetadata(vote, rpc(identity, { records: [good] }), false);
    assert.equal(first.name, 'Hostile');
    assert.equal(second.name, 'Good');
  });

  for (const failure of ['failVote', 'failInfo'] as const) {
    test(`looks again after ${failure}`, async () => {
      const vote = key().toBase58();
      const fake: Fake = { records: [good], [failure]: true };
      const connection = rpc(identity, fake);
      const failed = await getValidatorMetadata(vote, connection, false);
      assert.equal(failed.incomplete, true);
      assert.equal(failed.name, `Validator ${vote.slice(0, 4)}...${vote.slice(-4)}`);
      if (failure === 'failInfo') assert.equal(failed.identity, identity.toBase58());

      fake[failure] = false;
      const retried = await getValidatorMetadata(vote, connection, false);
      assert.equal(retried.name, 'Good');
      assert.equal(retried.incomplete, undefined);
    });
  }
});
