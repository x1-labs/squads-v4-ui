import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { useBatchApprovals, BatchApprovalItem, MAX_BATCH_APPROVALS } from '@/hooks/useBatchApprovals';
import { useMultisigData } from '@/hooks/useMultisigData';
import { useWallet } from '@solana/wallet-adapter-react';
import { useWalletModal } from '@solana/wallet-adapter-react-ui';
import { useQueryClient } from '@tanstack/react-query';
import { useAccess, useCanVote } from '@/hooks/useAccess';
import { toast } from 'sonner';
import { submitBatchApprovals } from '@/lib/transaction/batchApprovals';
import { panelSteps, type PanelStep } from '@/lib/transaction/toastSteps';
import { planBatchApprovals } from '@/lib/transaction/batchPlan';
import { NEEDS_VOTE } from '@/lib/transaction/proposalInstructions';
import { PublicKey } from '@solana/web3.js';
import { LeftOutReason, leftOutById, leftOutMessage } from './leftOut';
import {
  X,
  Trash2,
  CheckCircle,
  Layers,
  Loader2,
  CheckCircle2,
  XCircle,
  FileCheck,
} from 'lucide-react';

type ProgressStep = PanelStep | 'sending' | 'done' | 'error';

interface Progress {
  currentStep: ProgressStep;
  error?: string;
}

export function BatchApprovalPanel() {
  const { items, removeItem, removeItems, clearAll, itemCount } = useBatchApprovals();
  const { connection, programId, multisigAddress } = useMultisigData();
  const wallet = useWallet();
  const walletModal = useWalletModal();
  const queryClient = useQueryClient();
  const isMember = useAccess();
  const canVote = useCanVote();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [leftOutReasons, setLeftOutReasons] = useState<Record<string, string>>({});

  if (!multisigAddress || itemCount === 0) {
    return null;
  }

  const handleSubmit = async () => {
    if (!wallet.publicKey) {
      walletModal.setVisible(true);
      return;
    }

    if (!wallet.signTransaction) {
      toast.error('Your wallet does not support transaction signing.');
      return;
    }

    if (!programId) {
      toast.error('No multisig selected');
      return;
    }

    setIsSubmitting(true);
    setProgress({ currentStep: 'preparing' });

    try {
      // Proposals can change while they wait in the queue, so look again. What
      // cannot be approved stays queued, with the reason, before the wallet asks.
      const { ready, leftOut } = await planBatchApprovals(items, {
        connection,
        multisigPda: new PublicKey(multisigAddress),
        programId,
        member: wallet.publicKey,
      });
      setLeftOutReasons(leftOutById(leftOut));
      if (leftOut.length > 0) toast.warning(leftOutMessage(leftOut.length));

      if (ready.length > 0) {
        await submitBatchApprovals(
          ready,
          connection,
          multisigAddress,
          programId,
          wallet,
          panelSteps((step) => setProgress({ currentStep: step }), 'batch-approvals')
        );

        setProgress({ currentStep: 'done' });
        toast.success(`Approved ${ready.length} ${ready.length === 1 ? 'proposal' : 'proposals'}`);
        removeItems(ready.map((item) => item.id));
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['transactions'] }),
        queryClient.invalidateQueries({ queryKey: ['multisig'] }),
        queryClient.invalidateQueries({ queryKey: ['proposal'] }),
      ]);
    } catch (error: any) {
      const msg = error?.message || String(error);
      if (!msg.includes('User rejected')) {
        setProgress({ currentStep: 'error', error: msg });
        toast.error(msg.length > 200 ? msg.substring(0, 200) + '...' : msg);
      }
    } finally {
      setIsSubmitting(false);
      setTimeout(() => setProgress(null), 2000);
    }
  };

  const getProgressText = () => {
    if (!progress) return '';
    switch (progress.currentStep) {
      case 'preparing':
        return 'Preparing transaction...';
      case 'signing':
        return 'Please approve in your wallet...';
      case 'sending':
        return 'Sending transaction...';
      case 'confirming':
        return 'Confirming...';
      case 'expired':
        return 'The transaction expired in your wallet';
      case 'done':
        return 'Approvals submitted!';
      case 'error':
        return progress.error || 'Error occurred';
      default:
        return '';
    }
  };

  return (
    <Card className="border-primary/20 bg-primary/5 mb-6">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileCheck className="h-5 w-5 text-primary" />
            <CardTitle className="text-lg">Batch Approvals</CardTitle>
            <Badge
              variant={itemCount >= MAX_BATCH_APPROVALS ? 'destructive' : 'secondary'}
              className="ml-1"
            >
              {itemCount}/{MAX_BATCH_APPROVALS}
            </Badge>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={clearAll}
            disabled={isSubmitting}
            className="text-muted-foreground hover:text-destructive"
          >
            <Trash2 className="mr-1 h-4 w-4" />
            Clear
          </Button>
        </div>
        <CardDescription>
          Approve multiple proposals of this squad in a single transaction:{' '}
          <span className="break-all font-mono">{multisigAddress}</span>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* Queue items */}
        <div className="max-h-64 space-y-2 overflow-y-auto">
          {items.map((item) => (
            <BatchApprovalItemRow
              key={item.id}
              item={item}
              leftOutReason={leftOutReasons[item.id]}
              onRemove={() => removeItem(item.id)}
              disabled={isSubmitting}
            />
          ))}
        </div>

        {/* Progress display */}
        {isSubmitting && progress && (
          <div className="space-y-2 rounded-lg bg-muted/50 p-3">
            <div className="flex items-center gap-2">
              {progress.currentStep === 'done' ? (
                <CheckCircle2 className="h-4 w-4 text-green-500" />
              ) : progress.currentStep === 'error' ? (
                <XCircle className="h-4 w-4 text-red-500" />
              ) : (
                <Loader2 className="h-4 w-4 animate-spin" />
              )}
              <span className="text-sm">{getProgressText()}</span>
            </div>
          </div>
        )}

        {isMember && !canVote && <p className="text-xs text-red-500">{NEEDS_VOTE}</p>}

        {/* Submit button */}
        <Button
          className="w-full"
          onClick={handleSubmit}
          disabled={isSubmitting || !canVote || itemCount === 0}
        >
          {isSubmitting ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Submitting...
            </>
          ) : (
            <>
              <CheckCircle className="mr-2 h-4 w-4" />
              Approve {itemCount} {itemCount === 1 ? 'Proposal' : 'Proposals'}
            </>
          )}
        </Button>
      </CardContent>
    </Card>
  );
}

function BatchApprovalItemRow({
  item,
  leftOutReason,
  onRemove,
  disabled,
}: {
  item: BatchApprovalItem;
  leftOutReason?: string;
  onRemove: () => void;
  disabled: boolean;
}) {
  return (
    <div className="flex items-center justify-between rounded-lg bg-background p-2.5 shadow-sm">
      <div className="flex items-center gap-2.5 overflow-hidden">
        <div className="flex-shrink-0 text-muted-foreground">
          <Layers className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">#{item.transactionIndex}</p>
          <p className="truncate text-xs text-muted-foreground">{item.label}</p>
          <LeftOutReason reason={leftOutReason} />
        </div>
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="h-7 w-7 flex-shrink-0 p-0 text-muted-foreground hover:text-destructive"
        onClick={onRemove}
        disabled={disabled}
      >
        <X className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}
