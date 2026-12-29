import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { cleanText, fetchImageUrl, remoteImageUrl, websiteUrl } from './untrustedMetadata.ts';

describe('cleanText', () => {
  test('keeps ordinary names', () => {
    assert.equal(
      cleanText('  Nam-dok-mai 🤑 stake-earn-repeat ', 80),
      'Nam-dok-mai 🤑 stake-earn-repeat'
    );
    assert.equal(cleanText('XΞN⭒O⭒M', 80), 'XΞN⭒O⭒M');
  });

  test('drops everything that is not a non-empty string', () => {
    for (const value of [{ a: 1 }, ['x'], 5, true, null, undefined, '', '   ', '\u200b\u3164']) {
      assert.equal(cleanText(value, 80), undefined);
    }
  });

  test('strips control, bidirectional and invisible characters', () => {
    assert.equal(cleanText('US\u202eCD\u202c', 80), 'USCD');
    assert.equal(cleanText('\u2066US\u200bDC\u2069\u0000\u0000', 80), 'USDC');
    assert.equal(cleanText('US\u061c\u200f\u200eDC\u0007', 80), 'USDC');
    assert.equal(cleanText('two\n\tlines\u2028here', 80), 'two lines here');
  });

  test('caps the length and shows that it did', () => {
    assert.equal(cleanText('x'.repeat(80), 80), 'x'.repeat(80));
    assert.equal(cleanText('x'.repeat(81), 80), 'x'.repeat(79) + '…');
    // Never cuts an emoji in half.
    assert.equal(cleanText('🤑🤑🤑', 2), '🤑…');
  });
});

describe('remoteImageUrl', () => {
  test('accepts public https URLs', () => {
    assert.equal(remoteImageUrl(' https://example.com/a.png '), 'https://example.com/a.png');
  });

  test('refuses other schemes, credentials and non-strings', () => {
    for (const value of [
      'http://example.com/a.png',
      'ipfs://bafkreihaiegyrzgfqj6sga2m7xukfv35eyb6yiwtqf3eurmvnxnjr3mafi',
      'javascript:alert(1)',
      'data:image/svg+xml,<svg/>',
      'https://user:pass@example.com/a.png',
      'hhttps://example.com',
      'metadata.json',
      '',
      { href: 'https://example.com' },
      undefined,
      `https://example.com/${'a'.repeat(3000)}`,
    ]) {
      assert.equal(remoteImageUrl(value), undefined, String(value).slice(0, 60));
    }
  });

  test('refuses loopback, private and local hosts in every spelling', () => {
    for (const host of [
      'localhost',
      'LOCALHOST',
      'localhost.',
      'app.localhost',
      'worker:3003',
      'printer.local',
      'vault.internal',
      'nas.lan',
      'nas.home.arpa',
      '127.0.0.1:8125',
      '127.1',
      '2130706433',
      '0x7f000001',
      '0177.0.0.1',
      '10.0.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '[::1]',
      '[::ffff:127.0.0.1]',
      '[fd00::1]',
    ]) {
      assert.equal(remoteImageUrl(`https://${host}/a.png`), undefined, host);
    }
  });
});

describe('websiteUrl', () => {
  test('accepts http and https', () => {
    assert.equal(websiteUrl(' https://x1.xyz'), 'https://x1.xyz/');
    assert.equal(websiteUrl('http://example.com/a'), 'http://example.com/a');
  });

  test('refuses script URLs, credentials and non-strings', () => {
    for (const value of [
      'javascript:alert(1)',
      ' java\nscript:alert(1)',
      'data:text/html,x',
      'gttps://example.com',
      'example.com',
      'https://x1.xyz@evil.example/',
      { a: 1 },
      null,
    ]) {
      assert.equal(websiteUrl(value), undefined);
    }
  });
});

describe('fetchImageUrl', () => {
  let server: Server;
  let base: string;
  const seen: Record<string, string | undefined>[] = [];

  before(async () => {
    server = createServer((req, res) => {
      seen.push(req.headers as Record<string, string | undefined>);
      const json = (body: string) => {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(body);
      };
      if (req.url === '/ok') return json('{"name":"USDC","image":"https://example.com/a.png"}');
      if (req.url === '/embedded') return json('{"image":"data:image/png;base64,AAAA"}');
      if (req.url === '/object') return json('{"image":{"a":1}}');
      if (req.url === '/private') return json('{"image":"https://127.0.0.1/a.png"}');
      if (req.url === '/null') return json('null');
      if (req.url === '/broken') return json('{');
      if (req.url === '/big') return json(`{"pad":"${'x'.repeat(2_000_000)}"}`);
      if (req.url === '/text') {
        // GitHub serves raw files, JSON included, as plain text.
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
        return res.end('{"image":"https://example.com/a.png"}');
      }
      if (req.url === '/image') {
        res.writeHead(200, { 'content-type': 'image/png' });
        return res.end('png');
      }
      if (req.url === '/html') {
        res.writeHead(200, { 'content-type': 'text/html' });
        return res.end('<html>');
      }
      if (req.url === '/redirect') {
        res.writeHead(302, { location: '/ok' });
        return res.end();
      }
      if (req.url === '/hang') {
        // Headers and one byte arrive, the rest never does.
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.write('{');
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(() => {
    server.closeAllConnections();
    server.close();
  });

  test('reads a metadata file that is served as plain text', async () => {
    assert.equal(await fetchImageUrl(`${base}/text`), 'https://example.com/a.png');
  });

  test('returns the image that the JSON names', async () => {
    assert.equal(await fetchImageUrl(`${base}/ok`), 'https://example.com/a.png');
    assert.equal(await fetchImageUrl(`${base}/embedded`), 'data:image/png;base64,AAAA');
  });

  test('returns the URL itself when it is an image', async () => {
    assert.equal(await fetchImageUrl(`${base}/image`), `${base}/image`);
  });

  test('returns nothing when the JSON has no usable image', async () => {
    for (const path of ['/object', '/private', '/null', '/html']) {
      assert.equal(await fetchImageUrl(base + path), undefined, path);
    }
  });

  test('fails on an error status, broken JSON and an oversized body', async () => {
    await assert.rejects(fetchImageUrl(`${base}/missing`));
    await assert.rejects(fetchImageUrl(`${base}/broken`));
    await assert.rejects(fetchImageUrl(`${base}/big`), /too large/);
  });

  test('fails when a redirect ends at a refused host', async () => {
    await assert.rejects(fetchImageUrl(`${base}/redirect`), /redirected/);
  });

  test('gives up on a body that never ends', async () => {
    const started = Date.now();
    await assert.rejects(fetchImageUrl(`${base}/hang`, 200));
    assert.ok(Date.now() - started < 2000);
  });

  test('sends no referrer and no cookies', async () => {
    seen.length = 0;
    await fetchImageUrl(`${base}/ok`);
    assert.equal(seen[0].referer, undefined);
    assert.equal(seen[0].cookie, undefined);
  });
});
