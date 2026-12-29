import { Connection, PublicKey, type ParsedAccountData, VoteProgram } from '@solana/web3.js';
import { cleanText, remoteImageUrl, websiteUrl } from '../untrustedMetadata';

const CONFIG_PROGRAM_ID = new PublicKey('Config1111111111111111111111111111111111111');
const VALIDATOR_INFO_ACCOUNT = 'Va1idator1nfo111111111111111111111111111111';

// The limits of the `solana validator-info publish` command.
const MAX_NAME_LENGTH = 80;
const MAX_DETAILS_LENGTH = 300;

export interface ValidatorMetadata {
  voteAccount: string;
  identity?: string;
  name?: string;
  avatarUrl?: string;
  website?: string;
  details?: string;
  commission?: number;
  /** An RPC read failed, so this is not the validator's full record. */
  incomplete?: true;
}

export interface ValidatorInfo {
  name?: string;
  website?: string;
  details?: string;
  keybaseUsername?: string;
  iconUrl?: string;
}

// Both caches are keyed by RPC endpoint and address: one endpoint's answers must
// not outlive a switch to another. A failed read is never stored.
const validatorCache = new Map<string, { identity?: string; info?: ValidatorInfo }>();
const validatorInfoCache = new Map<string, ValidatorInfo>();

const cacheKey = (connection: Connection, address: string) =>
  `${connection.rpcEndpoint}|${address}`;

/** Validator identity (node pubkey) of a vote account, or null if it is not one. */
async function getValidatorIdentity(
  voteAccount: string,
  connection: Connection
): Promise<string | null> {
  const voteAccountInfo = await connection.getAccountInfo(new PublicKey(voteAccount));
  // Any other program's account could carry a trusted validator's identity here.
  if (!voteAccountInfo?.owner.equals(VoteProgram.programId)) return null;

  // Parse vote account data to get node pubkey (validator identity)
  // The node pubkey is at offset 4 in the vote account data
  return new PublicKey(voteAccountInfo.data.slice(4, 36)).toBase58();
}

/**
 * The info in a parsed Config account, or null unless `identity` signed it.
 * Anyone can create a Config account that lists another validator as a
 * non-signer. web3.js's `ValidatorInfo.fromConfigData` makes the same checks.
 */
export function parseValidatorInfo(parsed: any, identity: string): ValidatorInfo | null {
  const keys = parsed?.info?.keys;
  const configData = parsed?.info?.configData;
  if (
    !Array.isArray(keys) ||
    keys.length !== 2 ||
    keys[0]?.pubkey !== VALIDATOR_INFO_ACCOUNT ||
    keys[1]?.pubkey !== identity ||
    keys[1]?.signer !== true ||
    !configData ||
    typeof configData !== 'object'
  ) {
    return null;
  }

  const { keybaseUsername } = configData;
  return {
    name: cleanText(configData.name, MAX_NAME_LENGTH),
    website: websiteUrl(configData.website),
    details: cleanText(configData.details, MAX_DETAILS_LENGTH),
    keybaseUsername:
      typeof keybaseUsername === 'string' && /^\w{1,32}$/.test(keybaseUsername)
        ? keybaseUsername
        : undefined,
    iconUrl: remoteImageUrl(configData.iconUrl),
  };
}

// Fetch validator info from the Config program for a specific identity
async function getValidatorInfoForIdentity(
  identity: string,
  connection: Connection
): Promise<ValidatorInfo | null> {
  // Check cache first
  const key = cacheKey(connection, identity);
  if (validatorInfoCache.has(key)) {
    return validatorInfoCache.get(key)!;
  }

  // Fetch all validator info accounts (we need to do this because we can't filter by identity directly)
  const accounts = await connection.getParsedProgramAccounts(CONFIG_PROGRAM_ID, {
    filters: [
      {
        memcmp: {
          offset: 1,
          bytes: VALIDATOR_INFO_ACCOUNT,
        },
      },
    ],
  });

  // Find the account for our specific identity
  for (const account of accounts) {
    const accountData = account.account.data;
    if ('parsed' in accountData) {
      const info = parseValidatorInfo((accountData as ParsedAccountData).parsed, identity);
      if (info) {
        validatorInfoCache.set(key, info);
        return info;
      }
    }
  }

  return null;
}

/**
 * Name, links and image that a validator published about itself. `avatarUrl` is
 * present only when `loadImages` is on, because the validator picks its host.
 */
export async function getValidatorMetadata(
  voteAccount: string,
  connection: Connection,
  loadImages: boolean
): Promise<ValidatorMetadata> {
  const key = cacheKey(connection, voteAccount);
  let record = validatorCache.get(key);
  let incomplete = false;

  if (!record) {
    record = {};
    try {
      record.identity = (await getValidatorIdentity(voteAccount, connection)) ?? undefined;
      if (record.identity) {
        record.info = (await getValidatorInfoForIdentity(record.identity, connection)) ?? undefined;
      }
      validatorCache.set(key, record);
    } catch (error) {
      console.debug('Failed to read validator info for', voteAccount, error);
      incomplete = true;
    }
  }

  const { identity, info } = record;
  let avatarUrl: string | undefined;
  if (loadImages) {
    // Use the icon URL from the config program data first, then keybase
    avatarUrl =
      info?.iconUrl ??
      (info?.keybaseUsername && `https://keybase.io/${info.keybaseUsername}/picture`);
  }

  return {
    voteAccount,
    identity,
    name: info?.name ?? `Validator ${voteAccount.slice(0, 4)}...${voteAccount.slice(-4)}`,
    avatarUrl,
    website: info?.website,
    details: info?.details,
    ...(incomplete && { incomplete }),
  };
}
