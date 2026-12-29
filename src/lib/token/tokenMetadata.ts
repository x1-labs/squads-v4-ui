import { Connection, PublicKey } from '@solana/web3.js';
import { createUmi } from '@metaplex-foundation/umi-bundle-defaults';
import { safeFetchMetadata, findMetadataPda } from '@metaplex-foundation/mpl-token-metadata';
import { publicKey } from '@metaplex-foundation/umi';
import {
  unpackMint,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  ExtensionType,
  getExtensionData,
  type Mint,
} from '@solana/spl-token';
import { unpack } from '@solana/spl-token-metadata';
import { getLoadRemoteImages } from '../remoteImagesSetting';
import { cleanText, fetchImageUrl, remoteImageUrl } from '../untrustedMetadata';

export interface TokenMetadata {
  symbol?: string;
  name?: string;
  logoURI?: string;
  decimals?: number;
  address: string;
}

interface MintWithProgram {
  mintInfo: Mint;
  programId: PublicKey;
}

/** What the chain says about a token. The name and symbol come from nowhere else. */
interface OnChainMetadata {
  name?: string;
  symbol?: string;
  uri?: string;
}

const MAX_NAME_LENGTH = 64;
const MAX_SYMBOL_LENGTH = 20;

// Keyed by RPC endpoint and mint: one endpoint's answers must not outlive a
// switch to another. Null means the token has no metadata. A failed read is
// never stored.
const metadataCache = new Map<string, OnChainMetadata | null>();
/** Image of each metadata file that was read, by the file's URL. */
const imageCache = new Map<string, string | undefined>();

/**
 * Determine which token program a mint belongs to and return the mint info
 */
async function getMintWithProgram(
  mintAddress: PublicKey,
  connection: Connection
): Promise<MintWithProgram | null> {
  // First, get the account info to check the owner (single RPC call)
  const accountInfo = await connection.getAccountInfo(mintAddress, 'confirmed');
  if (!accountInfo) {
    return null;
  }

  // Determine the program based on the account owner
  let programId: PublicKey;
  if (accountInfo.owner.equals(TOKEN_2022_PROGRAM_ID)) {
    programId = TOKEN_2022_PROGRAM_ID;
  } else if (accountInfo.owner.equals(TOKEN_PROGRAM_ID)) {
    programId = TOKEN_PROGRAM_ID;
  } else {
    // Not a token mint
    return null;
  }

  try {
    return { mintInfo: unpackMint(mintAddress, accountInfo, programId), programId };
  } catch {
    return null;
  }
}

/**
 * Extract Token 2022 on-chain metadata from mint info
 */
function extractToken2022Metadata(mintInfo: Mint): OnChainMetadata | null {
  try {
    // Check if the mint has metadata extension
    if (!mintInfo.tlvData || mintInfo.tlvData.length === 0) {
      return null;
    }

    // Extract metadata from the Token 2022 extension
    const metadataExtension = getExtensionData(ExtensionType.TokenMetadata, mintInfo.tlvData);
    if (!metadataExtension) return null;

    // Parse the metadata extension buffer
    const metadata = unpack(metadataExtension);
    if (!metadata) return null;

    return metadata;
  } catch {
    return null;
  }
}

async function readOnChainMetadata(
  mintAddress: PublicKey,
  connection: Connection
): Promise<OnChainMetadata | null> {
  // First, determine which token program owns this mint
  const mintWithProgram = await getMintWithProgram(mintAddress, connection);

  // If it's a Token 2022 token, try to get on-chain metadata first
  let metadata: OnChainMetadata | null = null;
  if (mintWithProgram?.programId.equals(TOKEN_2022_PROGRAM_ID)) {
    metadata = extractToken2022Metadata(mintWithProgram.mintInfo);
  }

  // Fall back to Metaplex metadata for both Token Program and Token 2022 tokens
  if (!metadata) {
    const umi = createUmi(connection.rpcEndpoint);
    const metadataPda = findMetadataPda(umi, { mint: publicKey(mintAddress.toBase58()) });
    metadata = await safeFetchMetadata(umi, metadataPda);
  }

  const name = cleanText(metadata?.name, MAX_NAME_LENGTH);
  const symbol = cleanText(metadata?.symbol, MAX_SYMBOL_LENGTH);
  return name || symbol ? { name, symbol, uri: remoteImageUrl(metadata?.uri) } : null;
}

async function loadImage(uri: string): Promise<string | undefined> {
  if (!imageCache.has(uri)) {
    try {
      imageCache.set(uri, await fetchImageUrl(uri));
    } catch (error) {
      console.debug('Failed to load token metadata file', uri, error);
    }
  }
  return imageCache.get(uri);
}

/**
 * Token metadata, supporting both Token Program and Token 2022. The name and
 * symbol are the on-chain ones. `logoURI` is present only when the user turned
 * remote images on, because the token's creator picks its host. Never rejects.
 */
export async function getTokenMetadata(
  mintAddress: string | PublicKey,
  connection: Connection
): Promise<TokenMetadata> {
  const address = typeof mintAddress === 'string' ? mintAddress : mintAddress.toBase58();
  const fallbackSymbol = address.slice(0, 4) + '...';
  const cacheKey = `${connection.rpcEndpoint}|${address}`;

  let metadata = metadataCache.get(cacheKey);
  if (metadata === undefined) {
    try {
      metadata = await readOnChainMetadata(new PublicKey(address), connection);
      metadataCache.set(cacheKey, metadata);
    } catch (error) {
      console.debug('Failed to fetch metadata for', address, error);
      return { address, symbol: fallbackSymbol, name: 'Token name could not be read' };
    }
  }

  if (!metadata) {
    return { address, symbol: fallbackSymbol, name: 'Unknown Token' };
  }

  const { name, symbol, uri } = metadata;
  const logoURI = uri && getLoadRemoteImages() ? await loadImage(uri) : undefined;
  return { address, name, symbol, logoURI };
}

/**
 * Batch fetch token metadata
 */
export async function getMultipleTokenMetadata(
  mintAddresses: (string | PublicKey)[],
  connection: Connection
): Promise<Map<string, TokenMetadata>> {
  const results = new Map<string, TokenMetadata>();

  const promises = mintAddresses.map(async (mint) => {
    const address = typeof mint === 'string' ? mint : mint.toBase58();
    const metadata = await getTokenMetadata(mint, connection);
    results.set(address, metadata);
  });

  await Promise.all(promises);
  return results;
}

/**
 * Clear metadata cache
 */
export function clearMetadataCache(): void {
  metadataCache.clear();
  imageCache.clear();
}
