import { StakeNotice } from './StakeNotice';
import { StakeAccountInfo, canVaultWithdraw } from '@/lib/staking/validatorStakeUtils';
import { describeLockup } from '@/lib/staking/stakeInstructions';

/** Why the vault cannot withdraw from a stake account now. Empty when it can. */
export function StakeRestriction({ account }: { account: StakeAccountInfo }) {
  if (canVaultWithdraw(account)) return null;
  const vaultOwns = account.withdrawer === account.staker;

  return (
    <StakeNotice tone="amber">
      {!vaultOwns && (
        <p>
          The vault can&apos;t withdraw this stake. Only the withdrawer can:{' '}
          <span className="break-all font-mono">{account.withdrawer}</span>
        </p>
      )}
      {account.lockup && (
        <p>
          Locked until {describeLockup(account.lockup)}. Before then, a withdrawal also needs the
          signature of the custodian:{' '}
          <span className="break-all font-mono">{account.lockup.custodian}</span>
          {account.lockup.custodian === account.staker && ' (this vault)'}
        </p>
      )}
    </StakeNotice>
  );
}
