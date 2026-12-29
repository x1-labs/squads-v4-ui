import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { types as multisigTypes } from '@sqds/multisig';
import { PublicKey, Connection } from '@solana/web3.js';
import { lookUpSquad } from './squadLookup';
import { isAddress } from './squadPath';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function range(start: number, end: number): number[] {
  const result: number[] = [];
  for (let i = start; i <= end; i++) {
    result.push(i);
  }
  return result;
}

export const renderPermissions = (permissionsMask: number) => {
  const permissions = [];

  // Check each permission bit
  if ((permissionsMask & 1) === 1) permissions.push('Proposer');
  if ((permissionsMask & 2) === 2) permissions.push('Voter');
  if ((permissionsMask & 4) === 4) permissions.push('Executor');

  // Special case for all permissions
  if (permissionsMask === 7) {
    return 'Almighty (Proposer, Voter, Executor)';
  }

  return permissions.length > 0 ? permissions.join(', ') : 'None';
};

export const isMember = (publicKey: PublicKey, members: multisigTypes.Member[]) => {
  return members.find((v: multisigTypes.Member) => v.key.equals(publicKey));
};

export const validateSquadAddress = async (
  connection: Connection,
  address: string,
  programId: PublicKey
): Promise<{ isValid: boolean; error?: string }> => {
  if (!isAddress(address)) {
    return { isValid: false, error: 'Invalid Solana address format' };
  }

  try {
    const lookup = await lookUpSquad(connection, new PublicKey(address), programId);
    if (lookup.status === 'missing') {
      return { isValid: false, error: 'Address does not exist on chain' };
    }
    if (lookup.status === 'not-a-squad') {
      return { isValid: false, error: lookup.reason };
    }
    return { isValid: true };
  } catch (e) {
    return {
      isValid: false,
      error: 'Could not read this address from the RPC. Try again, or change the RPC in Settings.',
    };
  }
};
