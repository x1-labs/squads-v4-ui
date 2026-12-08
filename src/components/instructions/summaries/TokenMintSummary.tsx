import React from 'react';
import { Connection, PublicKey } from '@solana/web3.js';
import { InstructionSummaryProps } from '@/lib/instructions/types';
import { formatTokenAmount } from '@/lib/utils/formatters';
import { AddressWithButtons } from '@/components/AddressWithButtons';
import { getTokenMetadata, TokenMetadata } from '@/lib/token/tokenMetadata';
import {
  DestinationState,
  MintState,
  mintToPreflight,
  priorMintedAmount,
  readMintTo,
  supplyIncreasePercent,
} from '@/lib/token/mintTo';
import { isFinalProposalStatus } from '@/lib/preflight';
import { useProposalStatus } from './proposalStatus';
import { useProgramAccount } from './useProgramAccount';
import { DetailBlock, Field, PreflightBlock, usePreflightHeadline } from './vesting/shared';

interface MintAccounts {
  /** `undefined` when the read failed, `null` when the account is missing. */
  mint: MintState | null | undefined;
  destination: DestinationState | null | undefined;
}

async function loadMintAccounts(
  connection: Connection,
  mint: string,
  destination: string
): Promise<MintAccounts> {
  try {
    const {
      value: [mintInfo, destInfo],
    } = await connection.getMultipleParsedAccounts(
      [new PublicKey(mint), new PublicKey(destination)],
      { commitment: 'confirmed' }
    );
    const mintParsed = mintInfo && 'parsed' in mintInfo.data ? mintInfo.data.parsed : null;
    const destParsed = destInfo && 'parsed' in destInfo.data ? destInfo.data.parsed : null;
    return {
      mint:
        mintInfo && mintParsed?.type === 'mint'
          ? {
              owner: mintInfo.owner.toBase58(),
              decimals: mintParsed.info.decimals,
              supply: BigInt(mintParsed.info.supply),
              mintAuthority: mintParsed.info.mintAuthority ?? null,
            }
          : null,
      destination:
        destParsed?.type === 'account'
          ? {
              mint: destParsed.info.mint,
              owner: destParsed.info.owner,
              frozen: destParsed.info.state === 'frozen',
            }
          : null,
    };
  } catch (error) {
    console.warn('Failed to load mint accounts:', error);
    return { mint: undefined, destination: undefined };
  }
}

/**
 * SPL Token / Token-2022 `MintTo` and `MintToChecked`: what token, how much,
 * to whom, and how that moves total supply. Proposals the token program would
 * reject (wrong authority, wrong decimals, frozen or mismatched destination)
 * are flagged in red while the proposal can still execute.
 */
export const TokenMintSummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  connection,
  priorInstructions,
}) => {
  const ix = readMintTo(instruction);
  const mintedEarlier = priorMintedAmount(ix.mint, priorInstructions);
  const status = useProposalStatus();

  const { data: accounts, loading } = useProgramAccount(
    !!ix.mint && !!ix.destination && `${ix.mint}:${ix.destination}`,
    () => loadMintAccounts(connection, ix.mint!, ix.destination!)
  );
  const { data: metadata } = useProgramAccount<TokenMetadata>(ix.mint, () =>
    getTokenMetadata(ix.mint!, connection).catch(() => null)
  );

  const mint = accounts?.mint;
  const destination = accounts?.destination;
  const preflight = mintToPreflight(instruction.programId, ix, mint, destination);

  // On-chain decimals win; the checked instruction's own value is the fallback
  // while the mint loads (and is what the program verifies against).
  const decimals = mint?.decimals ?? ix.decimals;
  const symbol = metadata?.symbol;
  const amountText =
    ix.amount === null
      ? 'unknown amount'
      : decimals === null
        ? `${ix.amount.toLocaleString()} base units`
        : formatTokenAmount(ix.amount, decimals, symbol);

  const recipient = destination?.owner;
  const headline = usePreflightHeadline(preflight, loading, {
    subtitle: [
      metadata?.name && metadata.name !== symbol ? metadata.name : null,
      'New tokens are created — this increases total supply',
    ]
      .filter(Boolean)
      .join(' · '),
    tone: 'green',
  });

  const executed = isFinalProposalStatus(status);
  const supplyField = (() => {
    if (!mint || decimals === null) return null;
    const now = formatTokenAmount(mint.supply, decimals, symbol);
    // Once executed (or no longer executable) this mint is either already in
    // the supply or never will be, so only the current figure is meaningful.
    if (executed || ix.amount === null) {
      return <Field label="Current supply" value={now} />;
    }
    // Earlier mints of this token in the same proposal land first.
    const before = mint.supply + mintedEarlier;
    const from = formatTokenAmount(before, decimals, symbol);
    const after = formatTokenAmount(before + ix.amount, decimals, symbol);
    const pct = supplyIncreasePercent(before, ix.amount);
    const hint = [
      pct ? `+${pct}` : null,
      mintedEarlier > BigInt(0) ? 'counting earlier mints in this proposal' : null,
    ]
      .filter(Boolean)
      .join(' · ');
    return <Field label="Supply" value={`${from} → ${after}`} hint={hint || undefined} />;
  })();

  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-center gap-3">
        <TokenIcon logoURI={metadata?.logoURI} symbol={symbol} />
        <div className="flex-1">
          <div
            className={`font-semibold ${
              headline.tone === 'red'
                ? 'text-red-600 dark:text-red-400'
                : headline.tone === 'amber'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-green-600 dark:text-green-400'
            }`}
          >
            Mint {amountText}
          </div>
          <div className="text-xs text-muted-foreground">{headline.subtitle}</div>
        </div>
      </div>

      <DetailBlock>
        <Field
          label="Amount"
          value={amountText}
          hint={
            ix.amount === null
              ? undefined
              : `${ix.amount.toLocaleString()} base units${
                  decimals === null ? '' : ` at ${decimals} decimals`
                }`
          }
        />
        {supplyField}
      </DetailBlock>

      {recipient ? (
        <>
          <AddressWithButtons address={recipient} label="Recipient" />
          {ix.destination && <AddressWithButtons address={ix.destination} label="Token account" />}
        </>
      ) : (
        ix.destination && <AddressWithButtons address={ix.destination} label="To token account" />
      )}
      {ix.mint && <AddressWithButtons address={ix.mint} label="Token mint" />}
      {ix.authority && <AddressWithButtons address={ix.authority} label="Mint authority" />}

      <PreflightBlock preflight={preflight} loading={loading} />
    </div>
  );
};

/** Token logo, falling back to a coin badge when there is none or it fails. */
const TokenIcon: React.FC<{ logoURI?: string; symbol?: string }> = ({ logoURI, symbol }) => {
  const [failed, setFailed] = React.useState(false);
  if (logoURI && !failed) {
    return (
      <img
        src={logoURI}
        alt={symbol ?? 'token'}
        className="h-8 w-8 shrink-0 rounded-full"
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-green-100 dark:bg-green-900/30">
      <span className="text-lg">🪙</span>
    </div>
  );
};
