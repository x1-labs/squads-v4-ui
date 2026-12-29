import { PublicKey } from '@solana/web3.js';
import type { AccountInfo, Connection } from '@solana/web3.js';
import { BPF_LOADER_UPGRADEABLE_ID } from './programData';

/** `UpgradeableLoaderState::Buffer`: u32 state, u8 option flag, authority. The program bytes follow. */
const BUFFER_HEADER_SIZE = 37;
const BUFFER_STATE = 1;

type BufferHeader =
  | { kind: 'missing' }
  | { kind: 'notBuffer'; owner: string }
  | { kind: 'buffer'; authority: string | null };

export type ProgramHash = { sha256: string; size: number };

export type BufferCheck =
  | Exclude<BufferHeader, { kind: 'buffer' }>
  | { kind: 'unreadable' }
  /** `code` is null when the program bytes could not be read or hashed. */
  | { kind: 'buffer'; authority: string | null; code: ProgramHash | null };

export type BufferNotice = { tone: 'red' | 'amber'; text: string };

export function parseBufferHeader(info: AccountInfo<Buffer> | null): BufferHeader {
  if (!info) return { kind: 'missing' };
  const { data, owner } = info;
  if (
    !owner.equals(BPF_LOADER_UPGRADEABLE_ID) ||
    data.length < BUFFER_HEADER_SIZE ||
    data.readUInt32LE(0) !== BUFFER_STATE ||
    data[4] > 1
  ) {
    return { kind: 'notBuffer', owner: owner.toBase58() };
  }
  return {
    kind: 'buffer',
    authority:
      data[4] === 1 ? new PublicKey(data.subarray(5, BUFFER_HEADER_SIZE)).toBase58() : null,
  };
}

/**
 * SHA-256 of the program bytes without trailing zeros, the definition that
 * `solana-verify` uses for files, buffers and deployed programs. The output of
 * `solana program dump` keeps the zeros, so its plain `sha256sum` can differ.
 */
export async function programHash(bytes: Uint8Array): Promise<ProgramHash> {
  let size = bytes.length;
  while (size > 0 && bytes[size - 1] === 0) size--;
  const digest = await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes.subarray(0, size)));
  return { sha256: Buffer.from(digest).toString('hex'), size };
}

/** Reads the header first, and the whole account only when it is a buffer. Never rejects. */
export async function readBuffer(
  connection: Pick<Connection, 'getAccountInfo'>,
  address: string
): Promise<BufferCheck> {
  let key: PublicKey;
  let header: BufferHeader;
  try {
    key = new PublicKey(address);
    header = parseBufferHeader(
      await connection.getAccountInfo(key, {
        commitment: 'confirmed',
        dataSlice: { offset: 0, length: BUFFER_HEADER_SIZE },
      })
    );
  } catch (error) {
    console.warn('Failed to read the buffer account:', error);
    return { kind: 'unreadable' };
  }
  if (header.kind !== 'buffer') return header;

  try {
    const info = await connection.getAccountInfo(key, { commitment: 'confirmed' });
    // Parse again, so that the authority and the hash come from the same read.
    const latest = parseBufferHeader(info);
    if (latest.kind !== 'buffer') return latest;
    return { ...latest, code: await programHash(info!.data.subarray(BUFFER_HEADER_SIZE)) };
  } catch (error) {
    console.warn('Failed to hash the program buffer:', error);
    return { ...header, code: null };
  }
}

/** What an approver must know about the buffer of a pending upgrade. Empty when all checks passed. */
export function bufferNotices(
  check: BufferCheck,
  upgradeAuthority: string | undefined,
  statusKnown: boolean
): BufferNotice[] {
  const red = (text: string): BufferNotice => ({ tone: 'red', text });
  switch (check.kind) {
    case 'unreadable':
      return [
        red('Could not read the buffer account. Its authority and its code are not checked.'),
      ];
    case 'missing':
      return statusKnown
        ? [
            red(
              'The buffer account does not exist, so there is no code to review. ' +
                'It can still be created with any code after the vote.'
            ),
          ]
        : [
            {
              tone: 'amber',
              text:
                'The buffer account does not exist. That is normal after an upgrade has run, ' +
                'but the status of this proposal is not known.',
            },
          ];
    case 'notBuffer':
      return [
        red(
          `This account is not a program buffer, so there is no code to review. Its owner is ${check.owner}.`
        ),
      ];
  }

  const notices: BufferNotice[] = [];
  if (check.authority === null) {
    notices.push(red('The buffer has no authority. The loader would reject this upgrade.'));
  } else if (check.authority !== upgradeAuthority) {
    notices.push(
      red(
        'The buffer authority is not the upgrade authority. Its holder can still change this code ' +
          'after the vote. Ask for the buffer to be handed to the upgrade authority, then check ' +
          'the code hash again.'
      )
    );
  }
  if (check.code === null) {
    notices.push(red('Could not read or hash the program code. The code is not checked.'));
  } else if (check.code.size === 0) {
    notices.push(red('The buffer holds no program code.'));
  }
  return notices;
}
