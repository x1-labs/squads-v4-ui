import { PublicKey } from '@solana/web3.js';

/** Pages in `App.tsx` whose URL has no squad. They use the saved selection. */
const PAGES_WITHOUT_SQUAD = ['config', 'create', 'settings'];

export type PathSquad =
  | { kind: 'none' }
  | { kind: 'squad'; address: string }
  /** The URL names a squad, but not with a valid address. */
  | { kind: 'invalid' };

/** The round trip matters: a look-alike letter decodes to another key without an error. */
export function isAddress(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    return new PublicKey(value).toBase58() === value;
  } catch {
    return false;
  }
}

/** Segments of a path, decoded like react-router decodes its params. */
function segmentsOf(pathname: string): string[] {
  const segments = pathname.split('/').filter(Boolean);
  try {
    return segments.map(decodeURIComponent);
  } catch {
    return segments;
  }
}

/**
 * The squad that a URL is about. Components outside `<Routes>` cannot use
 * `useParams`, which is empty there, so everything reads the path instead.
 */
export function squadFromPath(pathname: string): PathSquad {
  const segments = segmentsOf(pathname);
  const [first] = segments;
  if (!first) return { kind: 'none' };
  // The router ignores case in the names of pages.
  if (segments.length === 1 && PAGES_WITHOUT_SQUAD.includes(first.toLowerCase())) {
    return { kind: 'none' };
  }
  return isAddress(first) ? { kind: 'squad', address: first } : { kind: 'invalid' };
}

/** The same page for another squad. A transaction page becomes the list, as its transaction belongs to one squad. */
export function pathForSquad(pathname: string, address: string): string {
  const page = squadFromPath(pathname).kind === 'squad' ? segmentsOf(pathname)[1] : undefined;
  return page ? `/${address}/${page}` : `/${address}`;
}
