/**
 * Whose token account an instruction pays into, for the cards that approvers
 * read. The account's owner can change between approval and execution, so this
 * also says when somebody other than the owner could bring that about.
 */
import { PublicKey, SystemProgram, type AccountInfo } from '@solana/web3.js';
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  getImmutableOwner,
  unpackAccount,
  unpackMint,
} from '@solana/spl-token';
import type { DecodedInstruction } from '../transaction/simpleDecoder';
import type { MintState } from './mintTo';

export interface TokenAccountState {
  mint: string;
  owner: string;
  closeAuthority: string | null;
  frozen: boolean;
  /** Holds the wrapped native token, so it can be closed while it has a balance. */
  isNative: boolean;
  /** Token-2022 extension: the account can never be given to another owner. */
  immutableOwner: boolean;
}

/** `null` when no token account has been set up at the address. */
export type TokenAccountRead = TokenAccountState | 'not-a-token-account' | null;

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
      mint: account.mint.toBase58(),
      owner: account.owner.toBase58(),
      closeAuthority: account.closeAuthority?.toBase58() ?? null,
      frozen: account.isFrozen,
      isNative: account.isNative,
      immutableOwner: getImmutableOwner(account) !== null,
    };
  } catch {
    return 'not-a-token-account';
  }
}

/** `null` when the account is missing or is not a token mint. */
export function readMint(address: string, info: AccountInfo<Buffer> | null): MintState | null {
  if (!info || !isTokenProgram(info.owner.toBase58())) return null;
  try {
    const mint = unpackMint(new PublicKey(address), info, info.owner);
    if (!mint.isInitialized) return null;
    return {
      owner: info.owner.toBase58(),
      decimals: mint.decimals,
      supply: mint.supply,
      mintAuthority: mint.mintAuthority?.toBase58() ?? null,
    };
  } catch {
    return null;
  }
}

export function isAssociatedAccount(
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

interface PriorEffects {
  /** Owner and mint the account is created with, when the proposal creates it. */
  owner: string | null;
  mint: string | null;
  /** The owner may no longer be the one on chain, or the one it was created for. */
  ownerChanged: boolean;
  closed: boolean;
}

/**
 * What earlier instructions in the same proposal do to a token account. One that
 * creates it settles the owner, because it fails unless the account ends up with
 * the owner it names; a later one can change the owner again.
 */
function priorEffects(address: string, prior: DecodedInstruction[] | undefined): PriorEffects {
  let effects: PriorEffects = { owner: null, mint: null, ownerChanged: false, closed: false };
  for (const ix of prior ?? []) {
    const at = (index: number) => ix.accounts[index]?.pubkey;
    if (ix.programId === ASSOCIATED_TOKEN_PROGRAM_ID.toBase58()) {
      // [payer, account, wallet, mint, system program, token program]. The derivation
      // is the check: the decoder names every such instruction "create".
      if (at(1) === address && isAssociatedAccount(address, at(2), at(3), at(5))) {
        effects = { owner: at(2)!, mint: at(3)!, ownerChanged: false, closed: false };
      }
      continue;
    }
    if (!isTokenProgram(ix.programId) || at(0) !== address) continue;
    const name = ix.instructionName.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    if (/^initializeaccount\d?$/.test(name)) {
      const named = name === 'initializeaccount' ? at(2) : ix.args?.owner;
      const owner = typeof named === 'string' ? named : null;
      effects = { owner, mint: at(1) ?? null, ownerChanged: owner === null, closed: false };
    } else if (name === 'setauthority') {
      effects = { ...effects, owner: null, ownerChanged: true };
    } else if (name === 'closeaccount') {
      effects = { owner: null, mint: null, ownerChanged: true, closed: true };
    }
  }
  return effects;
}

/** True when an earlier instruction in the proposal creates the token account. */
export function isCreatedEarlier(
  address: string | undefined,
  prior: DecodedInstruction[] | undefined
): boolean {
  // The mint, not the owner: a later instruction can change who owns the account.
  return !!address && priorEffects(address, prior).mint !== null;
}

export interface DestinationNotice {
  text: string;
  tone: 'red' | 'amber' | 'gray';
}

export interface DestinationCheck {
  owner: string | null;
  /** `owner` comes from an instruction in the proposal, not from the account. */
  fromProposal: boolean;
  notices: DestinationNotice[];
}

export function checkDestination(input: {
  address: string;
  /** Token program the instruction calls. */
  tokenProgram: string;
  /** `undefined` when the read failed. */
  account: TokenAccountRead | undefined;
  priorInstructions?: DecodedInstruction[];
  /** The proposal can no longer run, so nothing can change under it anymore. */
  isFinal: boolean;
}): DestinationCheck {
  const { address, account, isFinal } = input;
  const prior = priorEffects(address, input.priorInstructions);
  const current = account && account !== 'not-a-token-account' ? account : null;

  const base = {
    owner: current?.owner ?? prior.owner,
    fromProposal: !current && prior.owner !== null,
  };
  const result = (tone?: DestinationNotice['tone'], text?: string): DestinationCheck => ({
    ...base,
    notices: tone && text ? [{ tone, text }] : [],
  });

  if (isFinal) {
    if (account === undefined) return result('amber', 'Could not read this token account.');
    if (account === null) return result('gray', 'This token account does not exist now.');
    if (!current) return result('gray', 'This address is not a token account now.');
    return result();
  }

  if (prior.ownerChanged) {
    return result(
      'red',
      'An earlier instruction in this proposal can change who owns this token account.'
    );
  }
  if (account === 'not-a-token-account') {
    return result('red', 'This address is not a token account. The instruction would fail.');
  }
  if (account === undefined) {
    return prior.owner
      ? result(
          'amber',
          'Could not read the current state of this token account. The owner shown is the one this proposal creates it for.'
        )
      : result(
          'amber',
          'Could not read this token account, so its owner is unknown. Check it before you approve.'
        );
  }
  if (!current) {
    return prior.owner
      ? result()
      : result(
          'red',
          'This token account does not exist yet, and this proposal does not create it. Nobody can tell who will own it, so ask the proposer.'
        );
  }

  if (prior.owner && prior.owner !== current.owner) {
    return result(
      'red',
      `An earlier instruction creates this token account for ${prior.owner}, but it already belongs to another owner. The proposal would fail.`
    );
  }

  const { mint, owner, closeAuthority, isNative, immutableOwner } = current;
  const isAssociated = isAssociatedAccount(address, owner, mint, input.tokenProgram);
  if (closeAuthority && closeAuthority !== owner) {
    if (isNative) {
      return result(
        'amber',
        `${closeAuthority} can close this wrapped native account and take what it holds.`
      );
    }
    // Only the associated token program can create the address again, for the same owner.
    if (isAssociated) {
      return result(
        'gray',
        `${closeAuthority} can close this token account while it is empty. It can only be created again for the same owner.`
      );
    }
    return result(
      // With an immutable owner, the owner itself must have appointed the close authority.
      immutableOwner ? 'amber' : 'red',
      `${closeAuthority} can close this token account while it is empty, and it could then be created again for another owner before the proposal runs.`
    );
  }
  if (isAssociated || isNative || immutableOwner) return result();
  return result(
    'amber',
    "This is not the owner's associated token account. Check the token account address too, not only the owner."
  );
}

/**
 * The token a plain Transfer moves, which the instruction itself does not name.
 * The program only accepts two accounts of the same mint, so either one tells.
 */
export function transferMint(input: {
  source: string;
  destination: string;
  sourceAccount: TokenAccountRead | undefined;
  destinationAccount: TokenAccountRead | undefined;
  priorInstructions?: DecodedInstruction[];
}): string | null {
  const mintOf = (address: string, account: TokenAccountRead | undefined) => {
    const prior = priorEffects(address, input.priorInstructions);
    if (prior.mint || prior.closed) return prior.mint;
    return account && account !== 'not-a-token-account' ? account.mint : null;
  };
  return (
    mintOf(input.source, input.sourceAccount) ?? mintOf(input.destination, input.destinationAccount)
  );
}
