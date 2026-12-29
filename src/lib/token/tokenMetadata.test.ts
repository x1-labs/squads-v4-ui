import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Connection, Keypair, PublicKey } from '@solana/web3.js';
import {
  ExtensionType,
  MINT_SIZE,
  MintLayout,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from '@solana/spl-token';
import { pack } from '@solana/spl-token-metadata';
import {
  MPL_TOKEN_METADATA_PROGRAM_ID,
  getMetadataAccountDataSerializer,
} from '@metaplex-foundation/mpl-token-metadata';
import { publicKey } from '@metaplex-foundation/umi';
import { getTokenMetadata } from './tokenMetadata.ts';
import { getLoadRemoteImages, saveLoadRemoteImages } from '../remoteImagesSetting.ts';

const key = () => Keypair.generate().publicKey;

function mintData(): Buffer {
  const data = Buffer.alloc(MINT_SIZE);
  MintLayout.encode(
    {
      mintAuthorityOption: 0,
      mintAuthority: PublicKey.default,
      supply: BigInt(1000),
      decimals: 6,
      isInitialized: true,
      freezeAuthorityOption: 0,
      freezeAuthority: PublicKey.default,
    },
    data
  );
  return data;
}

type Fields = { name: string; symbol: string; uri: string };

/** A Token-2022 mint that carries its own metadata extension. */
function token2022Mint(mint: PublicKey, fields: Fields): Buffer {
  const value = Buffer.from(pack({ mint, additionalMetadata: [], ...fields }));
  const head = Buffer.alloc(4);
  head.writeUInt16LE(ExtensionType.TokenMetadata, 0);
  head.writeUInt16LE(value.length, 2);
  // Extensions start after the account size and the account type (1 = mint).
  return Buffer.concat([mintData(), Buffer.alloc(165 - MINT_SIZE), Buffer.from([1]), head, value]);
}

function metaplexAccount(mint: PublicKey, fields: Fields): Buffer {
  return Buffer.from(
    getMetadataAccountDataSerializer().serialize({
      ...fields,
      updateAuthority: publicKey(key().toBase58()),
      mint: publicKey(mint.toBase58()),
      sellerFeeBasisPoints: 0,
      creators: null,
      primarySaleHappened: false,
      isMutable: true,
      editionNonce: null,
      tokenStandard: null,
      collection: null,
      uses: null,
      collectionDetails: null,
      programmableConfig: null,
    })
  );
}

type Accounts = Map<string, { owner: string; data: Buffer }>;

/** An RPC endpoint that serves `accounts`, and fails while `down` is set. */
class FakeRpc {
  accounts: Accounts = new Map();
  down = false;
  calls = 0;
  server: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      this.calls++;
      if (this.down) {
        res.writeHead(500);
        return res.end('down');
      }
      const { id, params } = JSON.parse(body);
      const found = this.accounts.get(params[0]);
      const value = found && {
        owner: found.owner,
        data: [found.data.toString('base64'), 'base64'],
        executable: false,
        lamports: 1,
        rentEpoch: 0,
        space: found.data.length,
      };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id,
          result: { context: { slot: 1 }, value: value ?? null },
        })
      );
    });
  });
  connection!: Connection;

  async start() {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    const { port } = this.server.address() as AddressInfo;
    this.connection = new Connection(`http://127.0.0.1:${port}`, 'confirmed');
  }

  addToken2022(mint: PublicKey, fields: Fields) {
    this.accounts.set(mint.toBase58(), {
      owner: TOKEN_2022_PROGRAM_ID.toBase58(),
      data: token2022Mint(mint, fields),
    });
  }

  addMetaplexToken(mint: PublicKey, fields?: Fields) {
    this.accounts.set(mint.toBase58(), { owner: TOKEN_PROGRAM_ID.toBase58(), data: mintData() });
    if (!fields) return;
    const program = new PublicKey(MPL_TOKEN_METADATA_PROGRAM_ID);
    const [pda] = PublicKey.findProgramAddressSync(
      [Buffer.from('metadata'), program.toBuffer(), mint.toBuffer()],
      program
    );
    this.accounts.set(pda.toBase58(), {
      owner: program.toBase58(),
      data: metaplexAccount(mint, fields),
    });
  }
}

const rpc = new FakeRpc();
const otherRpc = new FakeRpc();
const realFetch = globalThis.fetch;
/** Requests for token metadata files, which must stay empty while images are off. */
let fileRequests: string[] = [];
let fileResponse: () => Response;

before(async () => {
  await rpc.start();
  await otherRpc.start();
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    },
  });
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input?.url ?? input);
    if (url.startsWith('http://127.0.0.1')) return realFetch(input, init);
    fileRequests.push(url);
    return fileResponse();
  }) as typeof fetch;
});
after(() => {
  globalThis.fetch = realFetch;
  for (const { server } of [rpc, otherRpc]) {
    server.closeAllConnections();
    server.close();
  }
});
beforeEach(() => {
  fileRequests = [];
  fileResponse = () =>
    new Response(
      JSON.stringify({ name: 'USD Coin', symbol: 'USDC', image: 'https://img.example/usdc.png' }),
      { headers: { 'content-type': 'application/json' } }
    );
  saveLoadRemoteImages(false);
});
afterEach(() => {
  rpc.down = false;
});

const FIELDS = { name: 'Xuni', symbol: 'XUNI', uri: 'https://host.example/xuni.json' };

describe('the setting', () => {
  test('is on until it is turned off', () => {
    localStorage.removeItem('x-load-remote-images');
    assert.equal(getLoadRemoteImages(), true);
    saveLoadRemoteImages(false);
    assert.equal(getLoadRemoteImages(), false);
    saveLoadRemoteImages(true);
    assert.equal(getLoadRemoteImages(), true);
  });
});

for (const kind of ['addToken2022', 'addMetaplexToken'] as const) {
  describe(`getTokenMetadata, ${kind}`, () => {
    test('contacts nobody but the RPC while images are off', async () => {
      const mint = key();
      rpc[kind](mint, FIELDS);
      assert.deepEqual(await getTokenMetadata(mint, rpc.connection), {
        address: mint.toBase58(),
        name: 'Xuni',
        symbol: 'XUNI',
        logoURI: undefined,
      });
      assert.deepEqual(fileRequests, []);
    });

    test('takes only the image from the file while images are on', async () => {
      const mint = key();
      rpc[kind](mint, FIELDS);
      saveLoadRemoteImages(true);
      const metadata = await getTokenMetadata(mint, rpc.connection);
      assert.equal(metadata.name, 'Xuni');
      assert.equal(metadata.symbol, 'XUNI');
      assert.equal(metadata.logoURI, 'https://img.example/usdc.png');

      // A cached image must not survive turning the setting off.
      saveLoadRemoteImages(false);
      assert.equal((await getTokenMetadata(mint, rpc.connection)).logoURI, undefined);
    });

    test('cleans and caps names', async () => {
      const mint = key();
      rpc[kind](mint, {
        name: 'US\u202eDC'.padEnd(200, 'x'),
        symbol: '\u200b US\u0007DC ',
        uri: '',
      });
      const metadata = await getTokenMetadata(mint, rpc.connection);
      assert.equal(metadata.name, `USDC${'x'.repeat(59)}…`);
      assert.equal(metadata.symbol, 'USDC');
    });
  });
}

describe('getTokenMetadata', () => {
  test('never requests a file from a private host', async () => {
    const mint = key();
    rpc.addToken2022(mint, { ...FIELDS, uri: 'https://127.0.0.1:8125/meta.json' });
    saveLoadRemoteImages(true);
    assert.equal((await getTokenMetadata(mint, rpc.connection)).logoURI, undefined);
    assert.deepEqual(fileRequests, []);
  });

  test('tries a failed image download again', async () => {
    const mint = key();
    rpc.addToken2022(mint, { ...FIELDS, uri: 'https://host.example/flaky.json' });
    saveLoadRemoteImages(true);
    const works = fileResponse;
    fileResponse = () => new Response('', { status: 503 });
    const failed = await getTokenMetadata(mint, rpc.connection);
    assert.equal(failed.name, 'Xuni');
    assert.equal(failed.logoURI, undefined);
    fileResponse = works;
    assert.ok((await getTokenMetadata(mint, rpc.connection)).logoURI);
  });

  test('keeps the answers of two endpoints apart', async () => {
    const mint = key();
    rpc.addMetaplexToken(mint, { name: 'Worthless', symbol: 'NIL', uri: '' });
    otherRpc.addMetaplexToken(mint, { name: 'USD Coin', symbol: 'USDC', uri: '' });
    // The endpoint saved in Settings must not redirect a lookup on another connection.
    localStorage.setItem('x-rpc-url', rpc.connection.rpcEndpoint);
    assert.equal((await getTokenMetadata(mint, rpc.connection)).symbol, 'NIL');
    assert.equal((await getTokenMetadata(mint, otherRpc.connection)).symbol, 'USDC');
  });

  test('remembers a token that has no metadata', async () => {
    const mint = key();
    rpc.addMetaplexToken(mint);
    const metadata = await getTokenMetadata(mint, rpc.connection);
    assert.equal(metadata.name, 'Unknown Token');
    assert.equal(metadata.symbol, `${mint.toBase58().slice(0, 4)}...`);
    const calls = rpc.calls;
    await getTokenMetadata(mint, rpc.connection);
    assert.equal(rpc.calls, calls);
  });

  test('does not remember a failed read, and says that it failed', async () => {
    const mint = key();
    rpc.addMetaplexToken(mint, { name: 'USD Coin', symbol: 'USDC', uri: '' });
    rpc.down = true;
    const failed = await getTokenMetadata(mint, rpc.connection);
    assert.equal(failed.name, 'Token name could not be read');
    rpc.down = false;
    assert.equal((await getTokenMetadata(mint, rpc.connection)).name, 'USD Coin');
  });
});
