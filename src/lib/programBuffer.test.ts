import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, PublicKey, SystemProgram } from '@solana/web3.js';
import type { AccountInfo, GetAccountInfoConfig } from '@solana/web3.js';
import { BPF_LOADER_UPGRADEABLE_ID } from './programData.ts';
import { bufferNotices, parseBufferHeader, programHash, readBuffer } from './programBuffer.ts';
import type { BufferCheck } from './programBuffer.ts';

const vault = Keypair.generate().publicKey;
const attacker = Keypair.generate().publicKey;
const address = Keypair.generate().publicKey.toBase58();

/** `UpgradeableLoaderState::Buffer` followed by the program bytes. */
function bufferData(authority: PublicKey | null, code: Uint8Array = Buffer.alloc(0)): Buffer {
  const header = Buffer.alloc(37);
  header.writeUInt32LE(1, 0);
  if (authority) {
    header[4] = 1;
    authority.toBuffer().copy(header, 5);
  }
  return Buffer.concat([header, code]);
}

const account = (data: Buffer, owner = BPF_LOADER_UPGRADEABLE_ID): AccountInfo<Buffer> => ({
  owner,
  data,
  executable: false,
  lamports: 1,
});

/** Answers each read with the next account (or error) and applies the data slice. */
function fakeConnection(...answers: (AccountInfo<Buffer> | null | Error)[]) {
  const configs: (GetAccountInfoConfig | undefined)[] = [];
  return {
    configs,
    async getAccountInfo(_key: PublicKey, config?: any) {
      configs.push(config);
      const answer = answers.length > 1 ? answers.shift()! : answers[0];
      if (answer instanceof Error) throw answer;
      const slice = config?.dataSlice;
      return answer && slice
        ? { ...answer, data: answer.data.subarray(slice.offset, slice.offset + slice.length) }
        : answer;
    },
  };
}

describe('parseBufferHeader', () => {
  test('reads the authority of a real buffer header from X1 mainnet', () => {
    const data = Buffer.from('AQAAAAFMjqFJdSNVW14QwzztAfMvEA4zpCwIbct3dlKSHbvINQ==', 'base64');
    assert.deepEqual(parseBufferHeader(account(data)), {
      kind: 'buffer',
      authority: '69r8QkLnjMBxjw2rU5AQySg9Ze79XNJuFqmDLTMcsf72',
    });
  });

  test('a buffer without an authority', () => {
    assert.deepEqual(parseBufferHeader(account(bufferData(null))), {
      kind: 'buffer',
      authority: null,
    });
  });

  test('a missing account', () => {
    assert.deepEqual(parseBufferHeader(null), { kind: 'missing' });
  });

  test('the same bytes under another owner are not a buffer', () => {
    assert.deepEqual(parseBufferHeader(account(bufferData(vault), SystemProgram.programId)), {
      kind: 'notBuffer',
      owner: SystemProgram.programId.toBase58(),
    });
  });

  test('other loader states and malformed data are not a buffer', () => {
    const owner = BPF_LOADER_UPGRADEABLE_ID.toBase58();
    const withTag = (tag: number) => {
      const data = bufferData(vault);
      data.writeUInt32LE(tag, 0);
      return data;
    };
    const badOption = bufferData(vault);
    badOption[4] = 2;
    for (const data of [
      withTag(0),
      withTag(2),
      withTag(3),
      badOption,
      bufferData(vault).subarray(0, 36),
      Buffer.alloc(0),
    ]) {
      assert.deepEqual(parseBufferHeader(account(data)), { kind: 'notBuffer', owner });
    }
  });
});

describe('programHash', () => {
  // Expected values are the output of `solana-verify get-executable-hash` for the same bytes.
  const ABC = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

  test('leaves out trailing zeros, as solana-verify does', async () => {
    assert.deepEqual(await programHash(Buffer.from('abc')), { sha256: ABC, size: 3 });
    assert.deepEqual(await programHash(Buffer.from('abc\0\0\0')), { sha256: ABC, size: 3 });
  });

  test('keeps zeros inside the code', async () => {
    const inner = await programHash(Buffer.from('ab\0c'));
    assert.equal(inner.size, 4);
    assert.notEqual(inner.sha256, ABC);
  });

  test('only zeros counts as no code', async () => {
    assert.deepEqual(await programHash(Buffer.alloc(8)), {
      sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      size: 0,
    });
  });
});

describe('readBuffer', () => {
  const code = Buffer.from('abc\0\0');

  test('reads the header first, then hashes the bytes after it', async () => {
    const connection = fakeConnection(account(bufferData(vault, code)));
    assert.deepEqual(await readBuffer(connection, address), {
      kind: 'buffer',
      authority: vault.toBase58(),
      code: await programHash(Buffer.from('abc')),
    });
    assert.deepEqual(connection.configs[0]?.dataSlice, { offset: 0, length: 37 });
    assert.equal(connection.configs[1]?.dataSlice, undefined);
  });

  test('does not read the full account when it is not a buffer', async () => {
    for (const info of [null, account(Buffer.alloc(500), SystemProgram.programId)]) {
      const connection = fakeConnection(info);
      assert.deepEqual(await readBuffer(connection, address), parseBufferHeader(info));
      assert.equal(connection.configs.length, 1);
    }
  });

  test('takes the authority from the same read as the hash', async () => {
    const connection = fakeConnection(
      account(bufferData(vault, code)),
      account(bufferData(attacker, code))
    );
    const check = await readBuffer(connection, address);
    assert.equal(check.kind === 'buffer' && check.authority, attacker.toBase58());
  });

  test('a failed read is unreadable, not missing', async () => {
    assert.deepEqual(await readBuffer(fakeConnection(new Error('429')), address), {
      kind: 'unreadable',
    });
    assert.deepEqual(await readBuffer(fakeConnection(null), 'Unknown'), { kind: 'unreadable' });
  });

  test('keeps the authority when only the full read fails', async () => {
    const connection = fakeConnection(account(bufferData(vault, code)), new Error('too large'));
    assert.deepEqual(await readBuffer(connection, address), {
      kind: 'buffer',
      authority: vault.toBase58(),
      code: null,
    });
  });
});

describe('bufferNotices', () => {
  const authority = vault.toBase58();
  const good: BufferCheck = { kind: 'buffer', authority, code: { sha256: 'aa', size: 3 } };
  const tones = (check: BufferCheck, statusKnown = true) =>
    bufferNotices(check, authority, statusKnown).map((n) => n.tone);

  test('nothing to report when the authorities match and the code was hashed', () => {
    assert.deepEqual(bufferNotices(good, authority, true), []);
  });

  test('red when someone else can still change the buffer', () => {
    const [notice] = bufferNotices({ ...good, authority: attacker.toBase58() }, authority, true);
    assert.equal(notice.tone, 'red');
    assert.match(notice.text, /can still change this code after the vote/);
  });

  test('red when the instruction names no upgrade authority', () => {
    assert.equal(bufferNotices(good, undefined, true)[0].tone, 'red');
  });

  test('red for no authority, no code, unhashed code, not a buffer, and a failed read', () => {
    assert.deepEqual(tones({ ...good, authority: null }), ['red']);
    assert.deepEqual(tones({ ...good, code: { sha256: 'aa', size: 0 } }), ['red']);
    assert.deepEqual(tones({ ...good, code: null }), ['red']);
    assert.deepEqual(tones({ kind: 'notBuffer', owner: address }), ['red']);
    assert.deepEqual(tones({ kind: 'unreadable' }), ['red']);
  });

  test('a missing buffer is red, but only amber when the proposal may be finished', () => {
    assert.deepEqual(tones({ kind: 'missing' }), ['red']);
    assert.deepEqual(tones({ kind: 'missing' }, false), ['amber']);
  });

  test('reports both a wrong authority and unhashed code', () => {
    assert.deepEqual(tones({ kind: 'buffer', authority: attacker.toBase58(), code: null }), [
      'red',
      'red',
    ]);
  });
});
