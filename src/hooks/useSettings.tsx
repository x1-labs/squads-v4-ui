import * as multisig from '@sqds/multisig';
// top level
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { getLoadRemoteImages, saveLoadRemoteImages } from '@/lib/remoteImagesSetting';

// Persisted settings are namespaced by the build's network (APP_NETWORK) so that
// running locally against different networks (`yarn dev` vs `yarn dev:mainnet`)
// keeps each network's overrides separate. Without this, an RPC URL or program id
// saved for one network leaks into another through the shared localhost origin and
// silently points the app at the wrong chain ("Address does not exist on chain").
// In production APP_NETWORK is unset, so the keys are unchanged and each network is
// already isolated by its own origin (multisig.testnet.x1.xyz vs multisig.x1.xyz).
const NETWORK_SUFFIX = process.env.APP_NETWORK ? `:${process.env.APP_NETWORK}` : '';
const RPC_URL_KEY = `x-rpc-url${NETWORK_SUFFIX}`;
const PROGRAM_ID_KEY = `x-program-id-v4${NETWORK_SUFFIX}`;
const EXPLORER_URL_KEY = `x-explorer-url${NETWORK_SUFFIX}`;
const STAKE_POOL_PROGRAM_ID_KEY = `x-stake-pool-program-id${NETWORK_SUFFIX}`;

export const DEFAULT_RPC_URL = process.env.APP_RPC_URL || 'https://rpc.testnet.x1.xyz'; // Default fallback

export const getRpcUrl = () => {
  if (typeof document !== 'undefined') {
    return localStorage.getItem(RPC_URL_KEY) || DEFAULT_RPC_URL;
  }
  return DEFAULT_RPC_URL;
};

export const useRpcUrl = () => {
  const queryClient = useQueryClient();

  const { data: rpcUrl } = useSuspenseQuery({
    queryKey: ['rpcUrl'],
    queryFn: () => Promise.resolve(getRpcUrl()),
  });

  const setRpcUrl = useMutation({
    mutationFn: (newRpcUrl: string) => {
      localStorage.setItem(RPC_URL_KEY, newRpcUrl);
      return Promise.resolve(newRpcUrl);
    },
    onSuccess: (newRpcUrl) => {
      queryClient.setQueryData(['rpcUrl'], newRpcUrl);
    },
  });

  return { rpcUrl, setRpcUrl };
};

const DEFAULT_PROGRAM_ID =
  process.env.APP_PROGRAM_ID || 'DDL3Xp6ie85DXgiPkXJ7abUyS2tGv4CGEod2DeQXQ941';

const getProgramId = () => {
  if (typeof window !== 'undefined') {
    return localStorage.getItem(PROGRAM_ID_KEY) || DEFAULT_PROGRAM_ID;
  }
  return DEFAULT_PROGRAM_ID;
};

export const useProgramId = () => {
  const queryClient = useQueryClient();

  const { data: programId } = useSuspenseQuery({
    queryKey: ['programId'],
    queryFn: () => Promise.resolve(getProgramId()),
  });

  const setProgramId = useMutation({
    mutationFn: (newProgramId: string) => {
      localStorage.setItem(PROGRAM_ID_KEY, newProgramId);
      return Promise.resolve(newProgramId);
    },
    onSuccess: (newProgramId) => {
      queryClient.setQueryData(['programId'], newProgramId);
    },
  });
  return { programId, setProgramId };
};

// explorer url
const DEFAULT_EXPLORER_URL = process.env.APP_EXPLORER_URL || 'https://explorer.x1.xyz';
const getExplorerUrl = () => {
  if (typeof window !== 'undefined') {
    return localStorage.getItem(EXPLORER_URL_KEY) || DEFAULT_EXPLORER_URL;
  }
  return DEFAULT_PROGRAM_ID;
};

export const useExplorerUrl = () => {
  const queryClient = useQueryClient();

  const { data: explorerUrl } = useSuspenseQuery({
    queryKey: ['explorerUrl'],
    queryFn: () => Promise.resolve(getExplorerUrl()),
  });

  const setExplorerUrl = useMutation({
    mutationFn: (newExplorerUrl: string) => {
      localStorage.setItem(EXPLORER_URL_KEY, newExplorerUrl);
      return Promise.resolve(newExplorerUrl);
    },
    onSuccess: (newExplorerUrl) => {
      queryClient.setQueryData(['explorerUrl'], newExplorerUrl);
    },
  });
  return { explorerUrl, setExplorerUrl };
};

// stake pool program id
const DEFAULT_STAKE_POOL_PROGRAM_ID =
  process.env.APP_STAKE_POOL_PROGRAM_ID || 'XPoo1Fx6KNgeAzFcq2dPTo95bWGUSj5KdPVqYj9CZux';
const getStakePoolProgramId = () => {
  if (typeof window !== 'undefined') {
    return localStorage.getItem(STAKE_POOL_PROGRAM_ID_KEY) || DEFAULT_STAKE_POOL_PROGRAM_ID;
  }
  return DEFAULT_STAKE_POOL_PROGRAM_ID;
};

export const useStakePoolProgramId = () => {
  const queryClient = useQueryClient();

  const { data: stakePoolProgramId } = useSuspenseQuery({
    queryKey: ['stakePoolProgramId'],
    queryFn: () => Promise.resolve(getStakePoolProgramId()),
  });

  const setStakePoolProgramId = useMutation({
    mutationFn: (newStakePoolProgramId: string) => {
      localStorage.setItem(STAKE_POOL_PROGRAM_ID_KEY, newStakePoolProgramId);
      return Promise.resolve(newStakePoolProgramId);
    },
    onSuccess: (newStakePoolProgramId) => {
      queryClient.setQueryData(['stakePoolProgramId'], newStakePoolProgramId);
    },
  });
  return { stakePoolProgramId, setStakePoolProgramId };
};

export const useLoadRemoteImages = () => {
  const queryClient = useQueryClient();

  const { data: loadRemoteImages } = useSuspenseQuery({
    queryKey: ['loadRemoteImages'],
    queryFn: () => Promise.resolve(getLoadRemoteImages()),
  });

  const setLoadRemoteImages = useMutation({
    mutationFn: (load: boolean) => {
      saveLoadRemoteImages(load);
      return Promise.resolve(load);
    },
    onSuccess: (load) => {
      queryClient.setQueryData(['loadRemoteImages'], load);
      // The stake pool list holds token image URLs, and its key has no setting in it.
      queryClient.removeQueries({ queryKey: ['stakePools'] });
    },
  });
  return { loadRemoteImages, setLoadRemoteImages };
};
