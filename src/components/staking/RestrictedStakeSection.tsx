import { Badge } from '../ui/badge';
import { StakeAccountActions } from './StakeAccountActions';
import { StakeRestriction } from './StakeRestriction';
import { StakeAccountInfo } from '@/lib/staking/validatorStakeUtils';
import { useValidatorsMetadata } from '@/hooks/useValidatorMetadata';
import { useNativeSymbol } from '@/hooks/useNativeSymbol';

type RestrictedStakeSectionProps = {
  title: string;
  description: string;
  accounts: StakeAccountInfo[];
  /** Number of all such accounts, when `accounts` has only the largest ones. */
  total?: number;
  vaultIndex: number;
};

/** Stake that the vault cannot withdraw now. It is not part of the vault's totals. */
export function RestrictedStakeSection({
  title,
  description,
  accounts,
  total = accounts.length,
  vaultIndex,
}: RestrictedStakeSectionProps) {
  const nativeSymbol = useNativeSymbol();
  const { data: validatorMetadata } = useValidatorsMetadata(
    accounts.map((account) => account.delegatedValidator).filter((v): v is string => !!v)
  );

  return (
    <div className="space-y-2 border-t pt-4">
      <h3 className="text-sm font-medium text-muted-foreground">
        {title} ({total})
      </h3>
      <p className="text-xs text-muted-foreground">{description}</p>
      {accounts.map((account) => (
        <div key={account.address} className="space-y-2 rounded-lg border border-dashed p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="break-all font-mono text-xs">{account.address}</p>
                <Badge variant="outline" className="w-fit px-2 py-0 text-xs">
                  {account.state}
                </Badge>
              </div>
              {account.delegatedValidator && (
                <p className="break-all text-xs text-muted-foreground">
                  {validatorMetadata?.get(account.delegatedValidator)?.name || 'Validator'}:{' '}
                  {account.delegatedValidator}
                </p>
              )}
              <p className="text-sm font-medium">
                {account.balance.toLocaleString(undefined, { maximumFractionDigits: 2 })}{' '}
                {nativeSymbol}
              </p>
            </div>
            <StakeAccountActions account={account} vaultIndex={vaultIndex} allStakeAccounts={[]} />
          </div>
          <StakeRestriction account={account} />
        </div>
      ))}
      {total > accounts.length && (
        <p className="text-xs text-muted-foreground">
          Showing the {accounts.length} largest of {total}.
        </p>
      )}
    </div>
  );
}
