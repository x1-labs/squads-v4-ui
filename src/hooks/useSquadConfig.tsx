import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { SavedSquad, SquadConfig } from '@/types/squad';
import { mergeEnvSquadsWithSaved, isEnvSquad, getEnvSquadLabel } from '@/lib/envSquads';
import { parseSquadConfig, withSquad } from '@/lib/squadConfig';

const SQUADS_STORAGE_KEY = 'x-squads-config';

const getSquadConfig = (): SquadConfig => {
  const stored =
    typeof window !== 'undefined' ? localStorage.getItem(SQUADS_STORAGE_KEY) : null;
  const { squads, selectedSquad } = parseSquadConfig(stored);

  // Merge environment squads with saved squads
  return { squads: mergeEnvSquadsWithSaved(squads), selectedSquad };
};

const saveSquadConfig = (config: SquadConfig) => {
  if (typeof window !== 'undefined') {
    // Only save non-env squads to localStorage
    const userSquads = config.squads.filter((squad) => !isEnvSquad(squad));
    const configToSave = {
      squads: userSquads,
      selectedSquad: config.selectedSquad,
    };
    localStorage.setItem(SQUADS_STORAGE_KEY, JSON.stringify(configToSave));
  }
};

export const useSquadConfig = () => {
  const queryClient = useQueryClient();

  const { data: squadConfig } = useSuspenseQuery({
    queryKey: ['squadConfig'],
    queryFn: () => Promise.resolve(getSquadConfig()),
  });

  const addSquad = useMutation({
    mutationFn: async ({
      select,
      ...squad
    }: Omit<SavedSquad, 'addedAt' | 'fromEnv'> & {
      /** Also makes it the selected squad. Without this, a selected squad stays selected. */
      select?: boolean;
    }) => {
      // Check if there's an environment label for this address
      const envLabel = getEnvSquadLabel(squad.address);

      const config = withSquad(
        getSquadConfig(),
        {
          ...squad,
          // Use environment label if available and no custom name was provided
          name:
            squad.name ||
            envLabel ||
            `Squad ${squad.address.slice(0, 4)}...${squad.address.slice(-4)}`,
          addedAt: Date.now(),
          fromEnv: false,
        },
        select
      );

      saveSquadConfig(config);
      return config;
    },
    onSuccess: (config) => {
      queryClient.setQueryData(['squadConfig'], config);
    },
  });

  const removeSquad = useMutation({
    mutationFn: async (address: string) => {
      const config = getSquadConfig();

      // Find the squad to remove
      const squadToRemove = config.squads.find((s: SavedSquad) => s.address === address);

      // Don't allow removing env squads
      if (squadToRemove && isEnvSquad(squadToRemove)) {
        console.warn('Cannot remove environment-configured squad');
        return config;
      }

      config.squads = config.squads.filter((s: SavedSquad) => s.address !== address);

      // If we removed the selected squad, select the first one or null
      if (config.selectedSquad === address) {
        config.selectedSquad = config.squads.length > 0 ? config.squads[0].address : null;
      }

      saveSquadConfig(config);
      return config;
    },
    onSuccess: (config) => {
      queryClient.setQueryData(['squadConfig'], config);
    },
  });

  const selectSquad = useMutation({
    mutationFn: async (address: string | null) => {
      const config = getSquadConfig();
      config.selectedSquad = address;
      saveSquadConfig(config);
      return config;
    },
    onSuccess: (config) => {
      queryClient.setQueryData(['squadConfig'], config);
      // Invalidate multisig queries to refresh with new address
      queryClient.invalidateQueries({ queryKey: ['multisig'] });
    },
  });

  const updateSquad = useMutation({
    mutationFn: async ({
      address,
      updates,
    }: {
      address: string;
      updates: Partial<Omit<SavedSquad, 'address' | 'addedAt'>>;
    }) => {
      const config = getSquadConfig();
      const squadIndex = config.squads.findIndex((s: SavedSquad) => s.address === address);

      if (squadIndex >= 0) {
        config.squads[squadIndex] = {
          ...config.squads[squadIndex],
          ...updates,
        };
        saveSquadConfig(config);
      }

      return config;
    },
    onSuccess: (config) => {
      queryClient.setQueryData(['squadConfig'], config);
    },
  });

  const selectedSquad = squadConfig.squads.find(
    (s: SavedSquad) => s.address === squadConfig.selectedSquad
  );

  return {
    squads: squadConfig.squads,
    selectedSquad,
    selectedAddress: squadConfig.selectedSquad,
    addSquad,
    removeSquad,
    selectSquad,
    updateSquad,
    isEnvSquad,
  };
};
