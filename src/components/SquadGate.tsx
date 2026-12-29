import { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useWallet } from '@solana/wallet-adapter-react';
import type * as multisig from '@sqds/multisig';
import { Button } from './ui/button';
import { FullAddress, ProblemPanel } from './ProblemPanel';
import { useMultisigData } from '@/hooks/useMultisigData';
import { useSquadConfig } from '@/hooks/useSquadConfig';
import { useSquadLookup } from '@/hooks/useServices';
import { squadFromPath } from '@/lib/squadPath';
import { isMember } from '@/lib/utils';

/**
 * Renders a page only after the squad in the URL was read from the chain, so no
 * page shows the vault of an address that is not a squad. Pages without a squad
 * in their URL always render.
 */
export function SquadGate({ children }: { children: ReactNode }) {
  const { kind } = squadFromPath(useLocation().pathname);

  if (kind === 'none') return children;
  if (kind === 'invalid') {
    return (
      <ProblemPanel title="This link has no valid squad address">
        <p>Check that you copied the whole link, or enter the squad address on the home page.</p>
      </ProblemPanel>
    );
  }
  return <SquadPage>{children}</SquadPage>;
}

function SquadPage({ children }: { children: ReactNode }) {
  const { multisigAddress, programId } = useMultisigData();
  const { data: lookup, error, isPending, refetch } = useSquadLookup();
  const { squads } = useSquadConfig();

  if (!multisigAddress || isPending) return <p>Loading...</p>;

  if (lookup?.status === 'found') {
    const isSaved = squads.some((squad) => squad.address === multisigAddress);
    return (
      <>
        {!isSaved && <UnsavedSquadNotice address={multisigAddress} account={lookup.account} />}
        {children}
      </>
    );
  }

  const address = (
    <p>
      <FullAddress>{multisigAddress}</FullAddress>
    </p>
  );
  const retry = <Button onClick={() => refetch()}>Try again</Button>;

  if (lookup?.status === 'not-a-squad') {
    return (
      <ProblemPanel title="This address is not a squad">
        {address}
        <p>{lookup.reason} Do not send funds to it.</p>
        <p>
          Squads program in Settings: <FullAddress>{programId.toBase58()}</FullAddress>
        </p>
      </ProblemPanel>
    );
  }
  if (lookup?.status === 'missing') {
    return (
      <ProblemPanel title="No squad found at this address" actions={retry}>
        {address}
        <p>No account exists there on this network. The squad may be on another network.</p>
      </ProblemPanel>
    );
  }
  return (
    <ProblemPanel title="Could not read this squad" actions={retry}>
      {address}
      <p>
        The RPC request failed, so nothing is known about this address. Try again, or change the RPC
        in{' '}
        <Link to="/settings" className="text-primary hover:underline">
          Settings
        </Link>
        .
      </p>
      {error && <p className="break-words text-xs">{error.message}</p>}
    </ProblemPanel>
  );
}

function UnsavedSquadNotice({
  address,
  account,
}: {
  address: string;
  account: multisig.generated.Multisig;
}) {
  const { addSquad } = useSquadConfig();
  const { publicKey } = useWallet();

  return (
    <div
      role="alert"
      className="space-y-2 rounded-lg border border-yellow-200 bg-yellow-50 p-4 text-sm text-yellow-700 dark:border-yellow-800 dark:bg-yellow-950/30 dark:text-yellow-400"
    >
      <h2 className="font-semibold text-yellow-800 dark:text-yellow-300">
        This is not one of your saved squads
      </h2>
      <p className="break-all font-mono">{address}</p>
      <p>Check the full address before you sign anything here or send funds to its vault.</p>
      {publicKey && (
        <p>
          {isMember(publicKey, account.members)
            ? 'Your wallet is a member, but anyone can create a squad and add your wallet to it.'
            : 'Your connected wallet is not a member of this squad.'}
        </p>
      )}
      <Button
        size="sm"
        variant="outline"
        disabled={addSquad.isPending}
        onClick={() => addSquad.mutate({ address, name: '' })}
      >
        Save this squad
      </Button>
    </div>
  );
}
