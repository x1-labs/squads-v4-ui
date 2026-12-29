import React from 'react';
import { Connection, PublicKey } from '@solana/web3.js';
import { unpackMint } from '@solana/spl-token';
import { InstructionSummaryProps } from '@/lib/instructions/types';
import { formatNativeAmount, formatTokenAmount } from '@/lib/utils/formatters';
import { toBigInt } from '@/lib/utils/anchorValues';
import { useNativeSymbol } from '@/hooks/useNativeSymbol';
import { AddressWithButtons } from '@/components/AddressWithButtons';
import { isFinalProposalStatus } from '@/lib/preflight';
import {
  TokenAccountRead,
  depositRecipient,
  readTokenAccount,
} from '@/lib/staking/depositRecipient';
import { useProposalStatus } from './proposalStatus';
import { useProgramAccount } from './useProgramAccount';

interface DepositAccounts {
  /** `undefined` when the read failed, `null` when the account does not exist. */
  destination: TokenAccountRead | undefined;
  decimals: number | null;
}

async function loadDepositAccounts(
  connection: Connection,
  destination: string,
  poolMint: string
): Promise<DepositAccounts> {
  try {
    const mint = new PublicKey(poolMint);
    const [destinationInfo, mintInfo] = await connection.getMultipleAccountsInfo(
      [new PublicKey(destination), mint],
      'confirmed'
    );
    let decimals: number | null = null;
    try {
      decimals = mintInfo && unpackMint(mint, mintInfo, mintInfo.owner).decimals;
    } catch {
      // Not a mint: the amount is shown in base units.
    }
    return { destination: readTokenAccount(destination, destinationInfo), decimals };
  } catch (error) {
    console.warn('Failed to load stake pool deposit accounts:', error);
    return { destination: undefined, decimals: null };
  }
}

const NOTICE_TONE = {
  red: 'font-medium text-red-600 dark:text-red-400',
  amber: 'text-amber-600 dark:text-amber-400',
  gray: 'text-muted-foreground',
};

/** `DepositSol`, and `DepositSolWithSlippage`, which adds a minimum payout. */
export const StakePoolDepositSummary: React.FC<InstructionSummaryProps> = ({
  instruction,
  connection,
  priorInstructions,
}) => {
  const nativeSymbol = useNativeSymbol();
  const isFinal = isFinalProposalStatus(useProposalStatus());
  const lamports = toBigInt(instruction.args?.lamports ?? instruction.args?.lamportsIn);
  const minimumOut = toBigInt(instruction.args?.minimumPoolTokensOut);

  // Both instructions take the same accounts:
  // 0: stakePool, 1: withdrawAuthority, 2: reserveStake, 3: fundingAccount (from),
  // 4: destinationPoolAccount, 5: managerFeeAccount, 6: referrerPoolAccount,
  // 7: poolMint, 8: systemProgram, 9: tokenProgram
  const account = (index: number) => instruction.accounts?.[index]?.pubkey || 'Unknown';
  const fromAddress = account(3);
  const destination = account(4);
  const referrer = account(6);
  const poolMint = account(7);

  const { data: accounts, loading } = useProgramAccount(`${destination}:${poolMint}`, () =>
    loadDepositAccounts(connection, destination, poolMint)
  );
  const recipient = depositRecipient({
    destination,
    payer: fromAddress,
    poolMint,
    tokenProgram: account(9),
    account: accounts?.destination,
    priorInstructions,
    isFinal,
  });

  const decimals = accounts?.decimals ?? null;
  const minimumText = !minimumOut
    ? 'None set. The pool tokens depend on the rate and fee when this executes.'
    : decimals === null
      ? `${minimumOut.toLocaleString()} base units of the pool token`
      : formatTokenAmount(minimumOut, decimals, 'pool tokens');

  return (
    <div className="space-y-2 text-sm">
      <div className="font-semibold">Stake Pool Deposit</div>
      <div className="grid grid-cols-[80px,1fr] gap-2">
        <span className="text-muted-foreground">Amount:</span>
        <span className="font-mono font-semibold">
          {lamports === null ? 'unknown amount' : formatNativeAmount(lamports, nativeSymbol)}
        </span>
      </div>
      <div className="grid grid-cols-[80px,1fr] gap-2">
        <span className="text-muted-foreground">Minimum:</span>
        <span className={minimumOut ? 'font-mono' : 'text-muted-foreground'}>{minimumText}</span>
      </div>
      <AddressWithButtons address={fromAddress} label="From" />
      <AddressWithButtons address={account(0)} label="To Pool" />

      <div className="space-y-2 border-t border-border/50 pt-2">
        <div className="text-xs font-medium text-muted-foreground">Pool tokens go to</div>
        {!loading && recipient.owner && (
          <AddressWithButtons
            address={recipient.owner}
            label={recipient.createdInProposal ? 'Owner' : 'Current owner'}
          />
        )}
        <AddressWithButtons address={destination} label="Token account" />
        {loading ? (
          <div className="text-xs text-muted-foreground">Checking who owns this account…</div>
        ) : (
          <>
            {recipient.createdInProposal && (
              <div className="text-xs text-muted-foreground">
                An earlier instruction in this proposal creates this account for the owner shown.
              </div>
            )}
            {recipient.notice && (
              <p className={NOTICE_TONE[recipient.notice.tone]}>{recipient.notice.text}</p>
            )}
          </>
        )}
        {referrer !== destination && <AddressWithButtons address={referrer} label="Referrer" />}
      </div>
    </div>
  );
};
