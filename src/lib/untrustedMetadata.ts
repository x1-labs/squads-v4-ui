/**
 * Checks for values that a token creator or a validator operator chose. They are
 * shown to approvers, so nothing here is trusted to have the right type.
 */

const MAX_URL_LENGTH = 2048;
const FETCH_TIMEOUT_MS = 5000;
const MAX_JSON_BYTES = 256 * 1024;

// Control characters, line separators, and everything that renders as nothing:
// bidirectional controls, zero-width characters and blank fillers.
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu;

/** One line of visible text, at most `maxLength` characters, or undefined. */
export function cleanText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  // Bounds the work: a name can be as long as an account allows.
  const text = value
    .slice(0, maxLength * 8)
    .replace(/\s+/g, ' ')
    .replace(INVISIBLE, '')
    .trim();
  const characters = Array.from(text);
  if (characters.length <= maxLength) return text || undefined;
  return `${characters.slice(0, maxLength - 1).join('')}…`;
}

function parseUrl(value: unknown): URL | undefined {
  if (typeof value !== 'string' || value.length > MAX_URL_LENGTH) return undefined;
  try {
    const url = new URL(value.trim());
    // `https://known-site.com@evil.com` opens evil.com.
    return url.username || url.password ? undefined : url;
  } catch {
    return undefined;
  }
}

/** A link that is safe to put in an `href`, or undefined. */
export function websiteUrl(value: unknown): string | undefined {
  const url = parseUrl(value);
  return url && ['http:', 'https:'].includes(url.protocol) ? url.href : undefined;
}

/**
 * An https URL on a public host name, or undefined. IP addresses are refused
 * altogether, which covers loopback and private ranges. A public name that
 * resolves to a private address cannot be detected from a browser.
 */
export function remoteImageUrl(value: unknown): string | undefined {
  const url = parseUrl(value);
  if (url?.protocol !== 'https:') return undefined;
  // `URL` has already turned 127.1, 0x7f000001 and the like into dotted form.
  const host = url.hostname.replace(/\.$/, '');
  const isIpAddress = host.startsWith('[') || /^[\d.]+$/.test(host);
  const isLocalName =
    !host.includes('.') || /\.(localhost|local|internal|intranet|lan|home|corp|arpa)$/.test(host);
  return isIpAddress || isLocalName ? undefined : url.href;
}

async function readJson(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) return undefined;
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return JSON.parse(text + decoder.decode());
    size += value.byteLength;
    if (size > MAX_JSON_BYTES) {
      await reader.cancel();
      throw new Error('Metadata file is too large');
    }
    text += decoder.decode(value, { stream: true });
  }
}

/**
 * The image that a token's metadata file names, or the URL itself when it is an
 * image. Undefined means there is none; a failed download throws. `url` must
 * come from `remoteImageUrl`.
 */
export async function fetchImageUrl(
  url: string,
  timeoutMs = FETCH_TIMEOUT_MS
): Promise<string | undefined> {
  const response = await fetch(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    // Stays in force while the body is read.
    signal: AbortSignal.timeout(timeoutMs),
  });
  const contentType = response.headers.get('content-type') ?? '';
  // GitHub serves raw files, JSON included, as plain text.
  const isJson = /^(application\/json|text\/plain)\b/i.test(contentType.trim());
  const redirectedToRefusedHost = response.redirected && !remoteImageUrl(response.url);
  if (!response.ok || !isJson || redirectedToRefusedHost) {
    await response.body?.cancel();
    if (!response.ok) throw new Error(`Metadata request failed with status ${response.status}`);
    if (redirectedToRefusedHost) throw new Error('Metadata request was redirected');
    return contentType.startsWith('image/') ? url : undefined;
  }

  const image = ((await readJson(response)) as { image?: unknown } | null)?.image;
  // An embedded image contacts nobody, and its size is limited with the file's.
  if (typeof image === 'string' && image.startsWith('data:image/')) return image;
  return remoteImageUrl(image);
}
