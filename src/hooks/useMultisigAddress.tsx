import { useMemo } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { useSquadConfig } from './useSquadConfig';
import { squadFromPath } from '@/lib/squadPath';

/**
 * The squad that is on screen. The URL decides it, so that the navigation, the
 * page and the buttons always mean the same squad. The saved selection counts
 * only on pages that have no squad in their URL.
 */
export const useMultisigAddress = () => {
  const { pathname } = useLocation();
  const { selectedAddress, addSquad } = useSquadConfig();

  const urlSquad = useMemo(() => squadFromPath(pathname), [pathname]);
  let multisigAddress: string | null = null;
  if (urlSquad.kind === 'squad') multisigAddress = urlSquad.address;
  if (urlSquad.kind === 'none') multisigAddress = selectedAddress;

  // Saves the squad. Call it only when the user asks for that.
  const setMultisigAddress = useMutation({
    mutationFn: (newAddress: string) => addSquad.mutateAsync({ address: newAddress, name: '' }),
  });

  return { multisigAddress, setMultisigAddress };
};
