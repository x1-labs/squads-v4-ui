import { PublicKey, SystemProgram, type AccountInfo } from '@solana/web3.js';
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  unpackAccount,
} from '@solana/spl-token';
import type { DecodedInstruction } from '../transaction/simpleDecoder';

/** `null` when no token account has been set up at the address yet. */
export type TokenAccountRead =
  | { owner: string; closeAuthority: string | null }
  | 'not-a-token-account'
  | null;

const isTokenProgram = (programId: string) =>
  programId === TOKEN_PROGRAM_ID.toBase58() || programId === TOKEN_2022_PROGRAM_ID.toBase58();

export function readTokenAccount(
  address: string,
  info: AccountInfo<Buffer> | null
): TokenAccountRead {
  // Anyone can send lamports to an address before an account is created there.
  if (!info || (info.owner.equals(SystemProgram.programId) && info.data.length === 0)) return null;
  if (!isTokenProgram(info.owner.toBase58())) return 'not-a-token-account';
  try {
    const account = unpackAccount(new PublicKey(address), info, info.owner);
    // Allocated only: whoever initializes it still chooses the owner.
    if (!account.isInitialized) return null;
    return {
      owner: account.owner.toBase58(),
      closeAuthority: account.closeAuthority?.toBase58() ?? null,
    };
  } catch {
    return 'not-a-token-account';
  }
}

function isAssociatedAccount(
  address: string,
  owner: string | undefined,
  mint: string | undefined,
  tokenProgram: string | undefined
): boolean {
  if (!owner || !mint || !tokenProgram) return false;
  try {
    return (
      getAssociatedTokenAddressSync(
        new PublicKey(mint),
        new PublicKey(owner),
        true,
        new PublicKey(tokenProgram)
      ).toBase58() === address
    );
  } catch {
    return false;
  }
}

const OWNER_CHANGES = /^(setauthority|closeaccount|initializeaccount\d*)$/;

/**
 * What earlier instructions in the same proposal do to the token account. The
 * associated token program only succeeds when the account ends up with the wallet
 * it was asked for, so a create instruction settles the owner until a later one
 * changes it again.
 */
function priorEffects(address: string, prior: DecodedInstruction[] | undefined) {
  let createdFor: string | null = null;
  let changed = false;
  for (const ix of prior ?? []) {
    const at = (index: number) => ix.accounts[index]?.pubkey;
    if (ix.programId === ASSOCIATED_TOKEN_PROGRAM_ID.toBase58()) {
      // The derivation is the check: the decoder names every such instruction "create".
      if (at(1) === address && isAssociatedAccount(address, at(2), at(3), at(5))) {
        createdFor = at(2)!;
        changed = false;
      }
    } else if (
      isTokenProgram(ix.programId) &&
      at(0) === address &&
      OWNER_CHANGES.test(ix.instructionName.replace(/[^a-zA-Z0-9]/g, '').toLowerCase())
    ) {
      createdFor = null;
      changed = true;
    }
  }
  return { createdFor, changed };
}

export interface DepositRecipient {
  /** Wallet that owns the destination token account, when known. */
  owner: string | null;
  /** The account does not exist yet; an earlier instruction creates it for `owner`. */
  createdInProposal: boolean;
  notice: { text: string; tone: 'red' | 'amber' | 'gray' } | null;
}

/** Who receives a stake pool deposit's pool tokens, and what is wrong with that. */
export function depositRecipient(input: {
  destination: string;
  /** The vault: the account that pays the deposit. */
  payer: string;
  poolMint: string;
  tokenProgram: string;
  /** `undefined` when the read failed. */
  account: TokenAccountRead | undefined;
  priorInstructions?: DecodedInstruction[];
  /** The proposal can no longer run, so nothing about the account can still go wrong. */
  isFinal: boolean;
}): DepositRecipient {
  const { destination, payer, account, isFinal } = input;
  const { createdFor, changed } = priorEffects(destination, input.priorInstructions);
  const current = account && account !== 'not-a-token-account' ? account : null;
  const isPayersOwn = isAssociatedAccount(destination, payer, input.poolMint, input.tokenProgram);
  const owner = current?.owner ?? createdFor;

  const result = (
    tone: 'red' | 'amber' | 'gray',
    text: string,
    shownOwner = owner
  ): DepositRecipient => ({
    owner: shownOwner,
    createdInProposal: account === null && createdFor !== null && shownOwner === createdFor,
    notice: { text, tone },
  });

  if (isFinal) {
    if (account === undefined) return result('amber', 'Could not read this token account.');
    if (account === null) return result('gray', 'This token account does not exist now.', null);
    if (!current) return result('gray', 'This address is not a token account now.', null);
    if (current.owner !== payer) {
      return result('amber', 'This token account does not belong to the account that pays.');
    }
    return { owner, createdInProposal: false, notice: null };
  }

  if (changed) {
    return result(
      'red',
      'An earlier instruction in this proposal can change who owns this token account.'
    );
  }
  if (!owner && account === null && isPayersOwn) {
    return result(
      'amber',
      'This token account does not exist yet. The deposit fails unless it is created first.',
      payer
    );
  }
  if (!owner) {
    if (account === undefined) {
      return result(
        'red',
        'Could not read this token account, so its owner is unknown. Check it before you approve.'
      );
    }
    return account === null
      ? result(
          'red',
          'This token account does not exist yet, so its owner is unknown. Whoever creates it decides who gets the pool tokens.'
        )
      : result('red', 'This address is not a token account. The deposit would fail.');
  }
  if (owner !== payer) {
    return result('red', 'The pool tokens go to a different owner than the account that pays.');
  }
  if (account === undefined) {
    return result(
      'amber',
      'Could not read the current state of this token account. The owner shown is the one this proposal creates it for.'
    );
  }
  if (createdFor === payer || isPayersOwn) {
    return { owner, createdInProposal: account === null, notice: null };
  }
  const closer = current?.closeAuthority;
  if (closer && closer !== payer) {
    return result(
      'red',
      `${closer} can close this token account while it is empty, and it could then be created again for another owner before the deposit runs.`
    );
  }
  return result(
    'amber',
    "This is not the payer's associated token account. This app does not show or unstake pool tokens held in other accounts."
  );
}
