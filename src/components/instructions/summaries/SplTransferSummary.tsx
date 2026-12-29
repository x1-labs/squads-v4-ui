import React from 'react';
import { Connection, PublicKey } from '@solana/web3.js';
import { InstructionSummaryProps } from '@/lib/instructions/types';
import { SplTransferData } from '@/lib/transaction/instructionTypes';
import { DecodedInstruction } from '@/lib/transaction/simpleDecoder';
import { formatTokenAmount } from '@/lib/utils/formatters';
import { AddressWithButtons } from '@/components/AddressWithButtons';
import { getTokenMetadata, TokenMetadata } from '@/lib/token/tokenMetadata';
import {
  TokenAccountRead,
  checkDestination,
  readMint,
  readTokenAccount,
  transferMint,
} from '@/lib/token/tokenDestination';
import { isFinalProposalStatus } from '@/lib/preflight';
import { useProposalStatus } from './proposalStatus';
import { TokenDestination } from './TokenDestination';
import { useProgramAccount } from './useProgramAccount';

interface TransferAccounts {
  /** `undefined` when the read failed, `null` when the account does not exist. */
  source: TokenAccountRead | undefined;
  destination: TokenAccountRead | undefined;
  mint: string | null;
  decimals: number | null;
}

async function loadTransferAccounts(
  connection: Connection,
  transfer: SplTransferData,
  priorInstructions: DecodedInstruction[] | undefined
): Promise<TransferAccounts> {
  const { fromTokenAccount: source, toTokenAccount: destination } = transfer;
  let sourceAccount: TokenAccountRead | undefined;
  let destinationAccount: TokenAccountRead | undefined;
  try {
    const [sourceInfo, destinationInfo] = await connection.getMultipleAccountsInfo(
      [new PublicKey(source), new PublicKey(destination)],
      'confirmed'
    );
    sourceAccount = readTokenAccount(source, sourceInfo);
    destinationAccount = readTokenAccount(destination, destinationInfo);
  } catch (error) {
    console.warn('Failed to load token accounts:', error);
  }

  const accounts = { source: sourceAccount, destination: destinationAccount };
  // TransferChecked names its mint and decimals, and the program verifies both.
  if (transfer.mint) return { ...accounts, mint: transfer.mint, decimals: transfer.decimals };

  const mint = transferMint({
    source,
    destination,
    sourceAccount,
    destinationAccount,
    priorInstructions,
  });
  let decimals: number | null = null;
  if (mint) {
    try {
      const mintInfo = await connection.getAccountInfo(new PublicKey(mint), 'confirmed');
      decimals = readMint(mint, mintInfo)?.decimals ?? null;
    } catch (error) {
      console.warn('Failed to load token mint:', error);
    }
  }
  return { ...accounts, mint, decimals };
}

/**
 * Summary component for SPL Token transfers
 * Handles both Transfer and TransferChecked instructions
 */
export const SplTransferSummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  connection,
  priorInstructions,
}) => {
  const isFinal = isFinalProposalStatus(useProposalStatus());
  const data = instruction.data as SplTransferData | undefined;
  const transfer =
    data?.amount !== undefined && data.fromTokenAccount && data.toTokenAccount ? data : undefined;

  const { data: accounts, loading } = useProgramAccount(
    transfer &&
      `${transfer.fromTokenAccount}:${transfer.toTokenAccount}:${transfer.mint ?? 'unknown'}`,
    () => loadTransferAccounts(connection, transfer!, priorInstructions)
  );
  const mint = transfer?.mint ?? accounts?.mint ?? null;
  const { data: metadata } = useProgramAccount<TokenMetadata>(mint ?? undefined, () =>
    getTokenMetadata(mint!, connection).catch(() => null)
  );

  if (!transfer) return null;

  // A plain Transfer does not say how many decimals the token has, so the
  // decoder's 0 is a placeholder.
  const decimals = transfer.mint ? transfer.decimals : (accounts?.decimals ?? null);
  const symbol = (mint && metadata?.symbol) || 'tokens';
  const amountText = !mint
    ? `${transfer.amount.toLocaleString()} base units of an unidentified token`
    : decimals === null
      ? `${transfer.amount.toLocaleString()} base units`
      : formatTokenAmount(transfer.amount, decimals, symbol);

  const source = accounts?.source;
  const sourceOwner = source && source !== 'not-a-token-account' ? source.owner : null;

  return (
    <div className="space-y-3 text-sm">
      {/* Header with token info */}
      <div className="flex items-center gap-3">
        {mint && metadata?.logoURI && (
          <img
            src={metadata.logoURI}
            alt={symbol}
            className="h-8 w-8 rounded-full"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
        )}
        <div className="flex-1">
          <div className="flex flex-wrap items-center gap-x-2">
            <span className="font-semibold text-blue-600 dark:text-blue-400">
              {mint && metadata?.symbol ? `${metadata.symbol} Transfer` : 'Token Transfer'}
            </span>
            <span className="text-lg font-bold text-foreground">{amountText}</span>
          </div>
          {mint && metadata?.name && metadata.name !== symbol && (
            <div className="text-xs text-muted-foreground">{metadata.name}</div>
          )}
          {!loading && !mint && (
            <p className="font-medium text-red-600 dark:text-red-400">
              Could not tell which token this is.
              {!isFinal && ' Check the source token account before you approve.'}
            </p>
          )}
          {!loading && mint && decimals === null && (
            <p className="text-amber-600 dark:text-amber-400">
              Could not read how many decimals this token has.
            </p>
          )}
        </div>
      </div>

      {/* Transfer details */}
      <div className="space-y-3 rounded-lg border border-border/50 bg-muted/30 p-3">
        <div className="space-y-1.5">
          <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            From
          </div>
          {sourceOwner && <AddressWithButtons address={sourceOwner} label="Current owner" />}
          <AddressWithButtons address={transfer.fromTokenAccount} label="Token account" />
        </div>

        <TokenDestination
          address={transfer.toTokenAccount}
          loading={loading}
          check={checkDestination({
            address: transfer.toTokenAccount,
            tokenProgram: instruction.programId,
            account: accounts?.destination,
            priorInstructions,
            isFinal,
          })}
        />

        {mint && (
          <div className="border-t border-border/50 pt-2">
            <AddressWithButtons address={mint} label="Token Mint" />
          </div>
        )}
      </div>
    </div>
  );
};
