import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readMemo } from './memo.ts';

const written = (bytes: Buffer) => readMemo(bytes.toString('utf8'), bytes.toString('hex'));

describe('readMemo', () => {
  test('returns the text that is on chain', () => {
    assert.deepEqual(written(Buffer.from('Invoice 42 ✓')), {
      text: 'Invoice 42 ✓',
      isValidText: true,
      hexReading: null,
    });
  });

  test('keeps a memo that looks like hex, and offers the decoding apart', () => {
    const memo = written(Buffer.from('313034373239'));
    assert.equal(memo.text, '313034373239');
    assert.equal(memo.hexReading, '104729');
  });

  test('offers no decoding that is not readable text', () => {
    for (const text of ['12345678', 'deadbeef', '123', '00', 'abc']) {
      const memo = written(Buffer.from(text));
      assert.equal(memo.text, text);
      assert.equal(memo.hexReading, null, text);
    }
  });

  test('says when the bytes are not text', () => {
    assert.equal(written(Buffer.from([0x68, 0x69, 0xff])).isValidText, false);
  });

  test('does without the raw bytes', () => {
    assert.equal(readMemo('hello', undefined).isValidText, true);
  });
});
