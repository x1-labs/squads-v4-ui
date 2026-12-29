import { PublicKey } from '@solana/web3.js';

export const BPF_LOADER_UPGRADEABLE_ID = new PublicKey(
  'BPFLoaderUpgradeab1e11111111111111111111111'
);

/** The account that holds a program's code and its upgrade authority. */
export function deriveProgramDataAddress(programId: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([programId.toBuffer()], BPF_LOADER_UPGRADEABLE_ID)[0];
}

/**
 * The derived program data address, for use in loader instructions. Throws when
 * the RPC reported a different one. SetAuthority names only this account, so a
 * wrong address would give away another program of the same vault.
 */
export function checkedProgramDataAddress(program: {
  programAddress: string;
  /** As reported by the RPC. */
  programDataAddress: string;
}): PublicKey {
  const derived = deriveProgramDataAddress(new PublicKey(program.programAddress));
  if (derived.toBase58() !== program.programDataAddress) {
    throw new Error(
      `The RPC endpoint reports the program data address ${program.programDataAddress || '(none)'}, ` +
        `but this program uses ${derived.toBase58()}. Do not continue. ` +
        'Check the RPC endpoint in Settings.'
    );
  }
  return derived;
}
