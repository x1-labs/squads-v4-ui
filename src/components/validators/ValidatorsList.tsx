import { useState } from 'react';
import { ValidatorInfo } from '@/lib/validators/validatorUtils';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { ChangeCommissionDialog } from './ChangeCommissionDialog';
import { WithdrawRewardsDialog } from './WithdrawRewardsDialog';
import { ChangeAuthorityDialog } from './ChangeAuthorityDialog';
import { ChevronRight, Wallet, Percent, Key } from 'lucide-react';
import { ValidatorDetails } from './ValidatorDetails';
import { useValidatorsMetadata } from '@/hooks/useValidatorMetadata';
import type { ValidatorMetadata } from '@/lib/staking/validatorMetadata';
import { ErrorBoundary } from '../ErrorBoundary';

interface ValidatorsListProps {
  validators: ValidatorInfo[];
}

export function ValidatorsList({ validators }: ValidatorsListProps) {
  const [showDetails, setShowDetails] = useState<string | null>(null);
  
  // Use vote account addresses for metadata lookup
  const voteAccountAddresses = validators.map(v => v.votePubkey.toBase58());
  const { data: validatorMetadata } = useValidatorsMetadata(voteAccountAddresses);

  return (
    <div className="space-y-3">
      {validators.map((validator) => {
        const voteAccount = validator.votePubkey.toBase58();
        return (
          <ErrorBoundary
            key={voteAccount}
            fallback={
              <div className="rounded-lg border bg-card p-4 text-sm">
                <p>This validator could not be shown. Vote account:</p>
                <p className="break-all font-mono text-xs text-muted-foreground">{voteAccount}</p>
              </div>
            }
          >
            <ValidatorRow
              validator={validator}
              metadata={validatorMetadata.get(voteAccount)}
              isExpanded={showDetails === voteAccount}
              onExpand={() => setShowDetails(voteAccount)}
              onClose={() => setShowDetails(null)}
            />
          </ErrorBoundary>
        );
      })}
    </div>
  );
}

interface ValidatorRowProps {
  validator: ValidatorInfo;
  metadata?: ValidatorMetadata;
  isExpanded: boolean;
  onExpand: () => void;
  onClose: () => void;
}

function ValidatorRow({ validator, metadata, isExpanded, onExpand, onClose }: ValidatorRowProps) {
  return (
    <div className="space-y-2">
      <div className="rounded-lg border bg-card p-4 transition-colors hover:bg-muted/30">
        <div className="flex items-start justify-between">
          <div className="flex-1 space-y-2">
            <div className="flex items-start gap-3">
              <div className="relative h-10 w-10">
                {metadata?.avatarUrl ? (
                  <img
                    src={metadata.avatarUrl}
                    alt={metadata.name || 'Validator'}
                    referrerPolicy="no-referrer"
                    className="h-10 w-10 rounded-full object-cover"
                    onError={(e) => {
                      // Hide broken image and show default avatar
                      (e.target as HTMLImageElement).style.display = 'none';
                      const defaultAvatar = e.currentTarget.nextElementSibling as HTMLElement;
                      if (defaultAvatar) defaultAvatar.style.display = 'flex';
                    }}
                  />
                ) : null}
                <div 
                  className={`h-10 w-10 rounded-full bg-gradient-to-br from-primary/20 to-primary/10 flex items-center justify-center ${metadata?.avatarUrl ? 'hidden' : ''}`}
                  style={{ display: metadata?.avatarUrl ? 'none' : 'flex' }}
                >
                  <span className="text-lg font-semibold text-primary">
                    {metadata?.name ? Array.from(metadata.name)[0].toUpperCase() : 'V'}
                  </span>
                </div>
              </div>
              <div className="flex-1">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="font-semibold">
                      {metadata?.name || `Validator ${validator.votePubkey.toBase58().slice(0, 8)}...`}
                    </h3>
                    {metadata?.website && (
                      <a 
                        href={metadata.website} 
                        target="_blank" 
                        rel="noopener noreferrer"
                        className="text-xs text-primary hover:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {metadata.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}
                      </a>
                    )}
                  </div>
                </div>
                <div className="mt-1 space-y-1">
                  <p className="text-xs text-muted-foreground">
                    Vote: {validator.votePubkey.toBase58().slice(0, 8)}...{validator.votePubkey.toBase58().slice(-8)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Identity: {validator.nodePubkey.toBase58().slice(0, 8)}...{validator.nodePubkey.toBase58().slice(-8)}
                  </p>
                </div>
              </div>
            </div>
            
            <div className="grid grid-cols-1 gap-2 text-sm sm:flex sm:flex-wrap sm:gap-4">
              <div className="flex justify-between sm:block">
                <span className="text-muted-foreground">Commission:</span>{' '}
                <span className="font-medium">{validator.commission}%</span>
              </div>
              <div className="flex justify-between sm:block">
                <span className="text-muted-foreground">Balance:</span>{' '}
                <span className="font-medium">{validator.balance.toFixed(4)} SOL</span>
              </div>
              <div className="flex justify-between sm:block">
                <span className="text-muted-foreground">Rewards:</span>{' '}
                <span className="font-medium text-green-600 dark:text-green-400">
                  {validator.rewards.toFixed(4)} SOL
                </span>
              </div>
            </div>
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={onExpand}
            className="ml-2"
          >
            <ChevronRight className={`h-4 w-4 transition-transform ${isExpanded ? 'rotate-90' : ''}`} />
          </Button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
          <WithdrawRewardsDialog validator={validator} />
          <ChangeCommissionDialog validator={validator} />
          <ChangeAuthorityDialog validator={validator} />
        </div>
      </div>

      {isExpanded && <ValidatorDetails validator={validator} onClose={onClose} />}
    </div>
  );
}
