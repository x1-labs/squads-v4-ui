import { LAMPORTS_PER_SOL } from '@solana/web3.js';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import SendTokens from './SendTokensButton';
import SendSol from './SendSolButton';
import { useMultisigData } from '~/hooks/useMultisigData';
import { useBalance, useGetTokens } from '~/hooks/useServices';
import { useState } from 'react';
import { getTokenMetadata } from '~/lib/token/tokenMetadata';
import { useLoadRemoteImages } from '~/hooks/useSettings';
import { useNativeSymbol } from '~/hooks/useNativeSymbol';
import { ErrorBoundary } from './ErrorBoundary';

type TokenListProps = {
  multisigPda: string;
};

// Format balance for display with appropriate decimal places
const formatBalance = (amount: number | null | undefined, decimals?: number): string => {
  if (amount === null || amount === undefined || isNaN(amount)) return '0';

  // For very small amounts, show more decimal places
  if (amount > 0 && amount < 0.0001) {
    return amount.toExponential(2);
  }

  // For the native token and others with high value, show 4 decimal places
  if (decimals === undefined || decimals === 9) {
    return amount.toLocaleString(undefined, {
      minimumFractionDigits: 0,
      maximumFractionDigits: 4,
    });
  }

  // For other tokens, adjust based on their decimals
  const maxDecimals = Math.min(decimals, 6);
  return amount.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
};

export function TokenList({ multisigPda }: TokenListProps) {
  const { vaultIndex } = useMultisigData();
  const { data: solBalance } = useBalance();
  const { data: tokens = null } = useGetTokens();
  const nativeSymbol = useNativeSymbol();

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>Assets</CardTitle>
        <CardDescription>Vault holdings</CardDescription>
      </CardHeader>
      <CardContent>
        {/* Native token balance */}
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-lg bg-muted/30 p-3 transition-colors hover:bg-muted/50">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-purple-500 to-pink-500">
                <span className="text-sm font-bold text-white">{nativeSymbol}</span>
              </div>
              <div>
                <p className="font-medium">{nativeSymbol}</p>
                <p className="text-sm text-muted-foreground">
                  {formatBalance((solBalance || 0) / LAMPORTS_PER_SOL, 9)} {nativeSymbol}
                </p>
              </div>
            </div>
            <SendSol multisigPda={multisigPda} vaultIndex={vaultIndex} />
          </div>

          {/* SPL Tokens */}
          {tokens && tokens.length > 0 && (
            <>
              <div className="my-2 border-t border-border" />
              {tokens.map((token) => (
                // Anyone can send a token, so a row that fails must not hide the others.
                <ErrorBoundary
                  key={token.pubkey.toBase58()}
                  fallback={
                    <div className="rounded-lg bg-muted/30 p-3 text-sm">
                      <p>This token could not be shown. Mint:</p>
                      <p className="break-all font-mono text-xs text-muted-foreground">
                        {token.account.data.parsed.info.mint}
                      </p>
                    </div>
                  }
                >
                  <TokenRow token={token} multisigPda={multisigPda} />
                </ErrorBoundary>
              ))}
            </>
          )}

          {/* Empty state */}
          {(!tokens || tokens.length === 0) && (!solBalance || solBalance === 0) && (
            <div className="py-8 text-center text-muted-foreground">
              <p className="text-sm">No assets in this vault</p>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

type VaultToken = NonNullable<ReturnType<typeof useGetTokens>['data']>[number];

function TokenRow({ token, multisigPda }: { token: VaultToken; multisigPda: string }) {
  const { connection, vaultIndex, programId } = useMultisigData();
  const { loadRemoteImages } = useLoadRemoteImages();
  const [failedImage, setFailedImage] = useState<string>();
  const { mint, tokenAmount } = token.account.data.parsed.info;

  const { data: metadata, isPending } = useQuery({
    queryKey: ['tokenMetadata', connection.rpcEndpoint, loadRemoteImages, mint],
    queryFn: () => getTokenMetadata(mint, connection),
  });

  return (
    <div className="flex items-center justify-between rounded-lg bg-muted/30 p-3 transition-colors hover:bg-muted/50">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-muted">
          {metadata?.logoURI && metadata.logoURI !== failedImage ? (
            <img
              src={metadata.logoURI}
              alt={metadata.symbol || 'Token'}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
              onError={() => setFailedImage(metadata.logoURI)}
            />
          ) : (
            <span className="text-xs font-bold text-foreground">
              {Array.from(metadata?.symbol || 'SPL')
                .slice(0, 4)
                .join('')}
            </span>
          )}
        </div>
        <div>
          <p className="break-all font-medium">
            {isPending ? (
              <span className="text-muted-foreground">Loading...</span>
            ) : (
              metadata?.name || metadata?.symbol || mint
            )}
          </p>
          <p className="text-sm text-muted-foreground">
            {formatBalance(tokenAmount.uiAmount, tokenAmount.decimals)}{' '}
            {metadata?.symbol || 'tokens'}
          </p>
          <p className="break-all font-mono text-xs text-muted-foreground">{mint}</p>
        </div>
      </div>
      <SendTokens
        mint={mint}
        tokenAccount={token.pubkey.toBase58()}
        decimals={tokenAmount.decimals}
        multisigPda={multisigPda}
        vaultIndex={vaultIndex}
        programId={programId.toBase58()}
      />
    </div>
  );
}
