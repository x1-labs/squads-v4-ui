import { useEffect, useRef } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { useSquadConfig } from '@/hooks/useSquadConfig';
import { useMultisigData } from '@/hooks/useMultisigData';
import { useNetwork } from '@/hooks/useNetwork';
import { getEnvSquads } from '@/lib/envSquads';
import { lookUpSquad } from '@/lib/squadLookup';
import { isMember } from '@/lib/utils';
import { PublicKey } from '@solana/web3.js';
import { SavedSquad } from '@/types/squad';

export function AutoAddEnvSquads() {
  const { publicKey } = useWallet();
  const { connection, programId } = useMultisigData();
  const { network } = useNetwork();
  const { addSquad, squads } = useSquadConfig();
  const hasCheckedRef = useRef<string | null>(null);

  useEffect(() => {
    // Wait for the network. Acting before detection resolves would check
    // addresses against a cluster we have not identified yet.
    if (!publicKey || !connection || !network) return;

    // Keyed by wallet, network and program, so switching one of them re-runs the
    // check. A squad absent from one cluster may exist on another.
    const checkKey = `${publicKey.toBase58()}:${network.id}:${programId.toBase58()}`;
    if (hasCheckedRef.current === checkKey) return;

    const checkAndAddEnvSquads = async () => {
      try {
        // Every env squad is a candidate. Filtering by name cannot work: the
        // label is identical across networks, so it carries no cluster
        // information. The on-chain lookup below decides instead.
        const envSquads = getEnvSquads();

        for (const envSquad of envSquads) {
          const alreadySaved = squads.some(
            (saved: SavedSquad) => saved.address === envSquad.address
          );
          if (alreadySaved) continue;

          try {
            const lookup = await lookUpSquad(
              connection,
              new PublicKey(envSquad.address),
              programId
            );
            if (lookup.status !== 'found') {
              // The squad belongs to another chain. The build inlines one set
              // of addresses while the RPC is user-configurable, so the two
              // routinely disagree. Expected, not a failure.
              console.debug(
                `${envSquad.name} (${envSquad.address}) is not on ${network.name}, skipping`
              );
              continue;
            }

            if (isMember(publicKey, lookup.account.members)) {
              addSquad.mutate({ address: envSquad.address, name: envSquad.name });
            }
          } catch (error) {
            console.error(`Failed to check membership for ${envSquad.name}:`, error);
          }
        }
      } catch (error) {
        console.error('Error auto-adding env squads:', error);
      }
    };

    // Small delay to ensure wallet is fully connected. The key is recorded only
    // once the check actually starts: a re-render inside the delay cancels the
    // timer, and marking it done up front would have left the check never run.
    const timer = setTimeout(() => {
      hasCheckedRef.current = checkKey;
      void checkAndAddEnvSquads();
    }, 500);
    return () => clearTimeout(timer);
    // `mutate` is the stable handle; the mutation object itself changes every
    // render. `squads` is omitted to prevent loops.
  }, [publicKey, connection, network, programId, addSquad.mutate]);

  return null;
}
