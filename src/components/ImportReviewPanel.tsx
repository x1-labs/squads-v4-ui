import { AlertTriangle } from 'lucide-react';
import type { ReactNode } from 'react';
import type { BalanceChange, ImportReview } from '@/lib/transaction/importReview';
import { formatTokenAmount } from '@/lib/utils/formatters';
import { useNativeSymbol } from '@/hooks/useNativeSymbol';
import { AddressWithButtons } from './AddressWithButtons';
import { Checkbox } from './ui/checkbox';

const Alert = ({ title, children }: { title: string; children: ReactNode }) => (
  <div role="alert" className="rounded-lg border border-destructive bg-destructive/10 p-3 text-sm">
    <div className="flex items-start gap-2">
      <AlertTriangle className="mt-0.5 h-5 w-5 flex-shrink-0 text-destructive" />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="font-semibold text-destructive">{title}</p>
        {children}
      </div>
    </div>
  </div>
);

/** Shown instead of the review when the message belongs to another vault. */
export const WrongVaultAlert = ({
  problem,
  payer,
  vault,
}: {
  problem: string;
  payer: string;
  vault: string;
}) => (
  <Alert title="This message is not for the selected vault">
    <p>{problem}</p>
    <AddressWithButtons address={payer} label="Made for" />
    <AddressWithButtons address={vault} label="Selected" />
  </Alert>
);

/** Shown when the message needs signatures that the squad cannot give. */
export const OtherSignersAlert = ({
  signers,
  accepted,
  onAcceptedChange,
}: {
  signers: ImportReview['otherSigners'];
  accepted: boolean;
  onAcceptedChange: (accepted: boolean) => void;
}) => (
  <Alert
    title={
      signers.some((signer) => signer.isWallet)
        ? 'This transaction uses your own wallet’s signature'
        : 'This transaction uses the signature of another wallet'
    }
  >
    <p>
      The squad signs only for its vault. Whoever executes this must sign with each wallet below,
      and the transaction can then move that wallet&apos;s funds.
    </p>
    {signers.map(({ address, isWallet }) => (
      <AddressWithButtons
        key={address}
        address={address}
        label={isWallet ? 'Your wallet' : 'Wallet'}
      />
    ))}
    <label className="flex items-start gap-2">
      <Checkbox
        className="mt-0.5"
        checked={accepted}
        onCheckedChange={(checked) => onAcceptedChange(checked === true)}
      />
      <span>I know why this transaction needs this.</span>
    </label>
  </Alert>
);

const signed = (amount: bigint, format: (amount: bigint) => string) =>
  amount < 0n ? `-${format(-amount)}` : `+${format(amount)}`;

/** What the simulation changed, one entry for each account. */
export const SimulatedChanges = ({
  changes,
  vault,
  wallet,
}: {
  changes: BalanceChange[];
  vault: string;
  wallet?: string;
}) => {
  const nativeSymbol = useNativeSymbol();
  const labelOf = (address: string) =>
    address === vault ? 'Vault' : address === wallet ? 'Your wallet' : 'Account';

  return (
    <div className="space-y-3 rounded-lg border border-border p-3 text-sm">
      <p className="font-semibold">Changes in the simulation</p>
      {changes.length === 0 && (
        <p className="text-muted-foreground">No balance and no owner changes.</p>
      )}
      {changes.map(({ address, lamports, token, newOwner }) => (
        <div key={address} className="space-y-1">
          <AddressWithButtons address={address} label={labelOf(address)} />
          {lamports !== 0n && (
            <p className="font-mono">
              {signed(lamports, (amount) => formatTokenAmount(amount, 9, nativeSymbol))}
            </p>
          )}
          {!!token?.amount && (
            <p className="break-all font-mono">
              {signed(token.amount, (amount) =>
                token.decimals === undefined
                  ? `${amount.toLocaleString('en-US')} base units`
                  : formatTokenAmount(amount, token.decimals)
              )}{' '}
              of token {token.mint}
            </p>
          )}
          {newOwner && (
            <p className="break-all font-medium text-destructive">
              This account gets a new owner: {newOwner}
            </p>
          )}
        </div>
      ))}
    </div>
  );
};
