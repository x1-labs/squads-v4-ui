import { type AccountInfo, PublicKey, TransactionMessage } from '@solana/web3.js';
import * as multisig from '@sqds/multisig';
import { AccountLayout, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import type { VaultMessage } from './messageAccounts';

export interface ImportReview {
  payer: string;
  /** False when the message was made for another vault or squad. */
  vaultSigns: boolean;
  /**
   * Signers besides the vault. The squad cannot sign for them, so the member who
   * executes must, and the proposal's instructions can then use that signature.
   */
  otherSigners: { address: string; isWallet: boolean }[];
}

/** Who has to sign an imported message, compared with the selected vault. */
export function reviewImport(
  message: TransactionMessage,
  vault: PublicKey,
  wallet: PublicKey | null
): ImportReview {
  const signers = new Set([message.payerKey.toBase58()]);
  for (const { keys } of message.instructions) {
    for (const { pubkey, isSigner } of keys) {
      if (isSigner) signers.add(pubkey.toBase58());
    }
  }
  const vaultSigns = signers.delete(vault.toBase58());
  return {
    payer: message.payerKey.toBase58(),
    vaultSigns,
    otherSigners: [...signers].map((address) => ({
      address,
      isWallet: address === wallet?.toBase58(),
    })),
  };
}

/** Why a message must not be proposed for the selected vault, or null when it can be. */
export function importProblem({ vaultSigns }: ImportReview): string | null {
  return vaultSigns
    ? null
    : 'The selected vault does not sign this message, so it was made for another vault or squad.';
}

/**
 * The message exactly as the proposal will store it. Decode this one for review,
 * because it is the one that members approve.
 */
export function storedMessage(message: TransactionMessage, vault: PublicKey): VaultMessage {
  const bytes = multisig.utils.transactionMessageToMultisigTransactionMessageBytes({
    // The SDK has its own copy of web3.js
    message: message as any,
    addressLookupTableAccounts: [],
    vaultPda: vault as any,
  });
  return multisig.types.transactionMessageBeet.deserialize(Buffer.from(bytes))[0] as VaultMessage;
}

type Account = Pick<AccountInfo<Buffer>, 'owner' | 'lamports' | 'data'>;

export interface BalanceChange {
  address: string;
  lamports: bigint;
  /** `amount` is in base units. `decimals` is missing when the mint could not be read. */
  token?: { mint: string; owner: string; amount: bigint; decimals?: number };
  /** Set when control of the account goes to another wallet or program. */
  newOwner?: string;
}

function tokenAccount({ owner, data }: Account) {
  const isToken = owner.equals(TOKEN_PROGRAM_ID) || owner.equals(TOKEN_2022_PROGRAM_ID);
  // A Token-2022 mint with extensions is longer than a token account too. The byte
  // after the base layout tells them apart: 2 is a token account.
  const isAccount =
    data.length === AccountLayout.span ||
    (data.length > AccountLayout.span && data[AccountLayout.span] === 2);
  if (!isToken || !isAccount) return null;
  const { mint, owner: holder, amount } = AccountLayout.decode(data);
  return { mint: mint.toBase58(), owner: holder.toBase58(), amount };
}

/** What a simulation changed, for accounts read before and after it. */
export function balanceChanges(
  addresses: string[],
  before: (Account | null)[],
  after: (Account | null)[]
): BalanceChange[] {
  return addresses.flatMap((address, i) => {
    const [a, b] = [before[i], after[i]];
    const change: BalanceChange = {
      address,
      lamports: BigInt(b?.lamports ?? 0) - BigInt(a?.lamports ?? 0),
    };
    const [was, is] = [a && tokenAccount(a), b && tokenAccount(b)];
    const token = is ?? was;
    if (token) {
      change.token = { ...token, amount: (is?.amount ?? 0n) - (was?.amount ?? 0n) };
    }
    if (a && b && b.lamports > 0) {
      if (!a.owner.equals(b.owner)) change.newOwner = b.owner.toBase58();
      else if (was && is && was.owner !== is.owner) change.newOwner = is.owner;
    }
    const changed = change.lamports !== 0n || change.token?.amount || change.newOwner;
    return changed ? [change] : [];
  });
}
