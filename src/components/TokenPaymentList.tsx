import type { TokenPayment } from '@/lib/transaction/tokenPayments';

/** Who gets the tokens of a proposal, as the chain says now. Shown before an execute. */
export const TokenPaymentList = ({ payments }: { payments: TokenPayment[] }) => (
  <div className="rounded-lg border border-border/50 bg-muted/30 p-3 text-sm">
    <p className="font-medium">Tokens go to</p>
    <ul className="mt-2 max-h-48 space-y-2 overflow-y-auto">
      {payments.map(({ account, owner, settled }) => (
        <li key={account} className="[overflow-wrap:anywhere]">
          {owner ? (
            <span className="font-mono text-xs">{owner}</span>
          ) : (
            <span>No owner: there is no token account at this address now</span>
          )}
          {!settled && (
            <span className="block text-xs text-amber-600 dark:text-amber-400">
              Token account <span className="font-mono">{account}</span>, which can still get
              another owner
            </span>
          )}
        </li>
      ))}
    </ul>
  </div>
);
