/**
 * Who gets the tokens that a stored transaction pays out, read from the chain at
 * the moment a member approves or executes it.
 *
 * A proposal names a token account, not a person. Whoever may close that account
 * can create it again at the same address for another owner. The exception is an
 * owner's associated token account: only the associated token program can create
 * that address, and always for the same owner.
 */
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  TokenInstruction,
  TransferFeeInstruction,
} from '@solana/spl-token';
import * as multisig from '@sqds/multisig';
import type { AccountInfo, Connection, PublicKey } from '@solana/web3.js';
import { getMultipleAccountsInfoChunked } from '../proposals';
import { loadSquadsTransaction } from '../squadsAccounts';
import type { SquadsTransaction } from '../squadsAccounts';
import { isAssociatedAccount, readTokenAccount } from '../token/tokenDestination';
import { accountAt, loadLookupTables, resolveMessageAccounts } from './messageAccounts';
import type { LookupTable, VaultMessage } from './messageAccounts';

/** A token account that an instruction pays into. */
export interface TokenDestination {
  /** The address, or words that say why it could not be read. */
  account: string;
  /** Null when the address could not be read. */
  address: PublicKey | null;
  /** The wallet for which an earlier instruction creates the account. */
  createdFor: string | null;
}

export interface TokenPayment {
  account: string;
  /** The owner now. Null when there is no token account at the address. */
  owner: string | null;
  /** The address cannot get another owner before the transaction runs. */
  settled: boolean;
}

/** Position of the token account that an instruction of a token program pays into. */
function destinationIndex(data: ArrayLike<number>): number | null {
  switch (data[0]) {
    case TokenInstruction.Transfer:
    case TokenInstruction.MintTo:
    case TokenInstruction.MintToChecked:
      return 1;
    case TokenInstruction.TransferChecked:
      return 2;
    case TokenInstruction.TransferFeeExtension:
      return data[1] === TransferFeeInstruction.TransferCheckedWithFee ? 2 : null;
    default:
      return null;
  }
}

/** The token accounts that each message pays into. The messages run in this order. */
export function tokenDestinations(
  messages: VaultMessage[],
  tables: Map<string, LookupTable>
): TokenDestination[][] {
  const createdFor = new Map<string, string>();
  return messages.map((message) => {
    const accounts = resolveMessageAccounts(message, tables);
    const found = new Map<string, TokenDestination>();
    for (const { programIdIndex, accountIndexes, data } of message.instructions) {
      const program = accountAt(accounts, programIdIndex).pubkey;
      const at = (position: number) => accountAt(accounts, accountIndexes[position]);

      // [payer, account, wallet, ...]. It fails for an address that is not the
      // wallet's associated token account.
      if (program.equals(ASSOCIATED_TOKEN_PROGRAM_ID)) {
        createdFor.set(at(1).pubkey.toBase58(), at(2).pubkey.toBase58());
        continue;
      }
      if (!program.equals(TOKEN_PROGRAM_ID) && !program.equals(TOKEN_2022_PROGRAM_ID)) continue;
      const position = destinationIndex(data);
      if (position === null) continue;
      const { pubkey, unresolved } = at(position);
      const account = pubkey.toBase58();
      if (found.has(account)) continue;
      found.set(account, {
        account,
        address: unresolved ? null : pubkey,
        createdFor: createdFor.get(account) ?? null,
      });
    }
    return [...found.values()];
  });
}

export interface StoredTransaction {
  connection: Connection;
  multisigPda: PublicKey;
  transactionIndex: number;
  programId: PublicKey;
}

/** The messages of a transaction that nobody has executed yet, in the order they run. */
async function loadMessages(
  transaction: SquadsTransaction,
  { connection, multisigPda, transactionIndex, programId }: StoredTransaction
): Promise<VaultMessage[]> {
  if (transaction.kind === 'config') return [];
  if (transaction.kind === 'vault') return [transaction.account.message];
  const infos = await getMultipleAccountsInfoChunked(
    connection,
    Array.from(
      { length: transaction.account.size },
      (_, i) =>
        multisig.getBatchTransactionPda({
          multisigPda,
          batchIndex: BigInt(transactionIndex),
          transactionIndex: i + 1,
          programId,
        })[0]
    )
  );
  return infos.map((info) => {
    if (!info) throw new Error('A part of this batch could not be read.');
    return multisig.accounts.VaultBatchTransaction.fromAccountInfo(info)[0].message;
  });
}

/** Every token account that a transaction pays into, for a member who approves it. */
export async function destinationsToApprove(
  transaction: SquadsTransaction,
  target: StoredTransaction
): Promise<TokenDestination[]> {
  const messages = await loadMessages(transaction, target);
  return tokenDestinations(messages, await loadLookupTables(target.connection, messages)).flat();
}

/** The same for a transaction that is not loaded yet. Throws when it cannot be read. */
export async function loadDestinationsToApprove(
  target: StoredTransaction
): Promise<TokenDestination[]> {
  const { connection, multisigPda, transactionIndex, programId } = target;
  const [address] = multisig.getTransactionPda({
    multisigPda,
    index: BigInt(transactionIndex),
    programId,
  });
  const transaction = await loadSquadsTransaction(connection, address, programId);
  if (!transaction) throw new Error('This transaction no longer exists on chain.');
  return destinationsToApprove(transaction, target);
}

function readPayment(
  { account, createdFor }: TokenDestination,
  info: AccountInfo<Buffer> | null
): TokenPayment {
  const current = readTokenAccount(account, info);
  if (current === null && createdFor) return { account, owner: createdFor, settled: true };
  if (!info || current === null || current === 'not-a-token-account') {
    return { account, owner: null, settled: false };
  }
  const { owner, mint } = current;
  return {
    account,
    owner,
    settled: isAssociatedAccount(account, owner, mint, info.owner.toBase58()),
  };
}

/**
 * Reads who owns the token accounts now, each one once: the parts of a batch can
 * pay into the same account. Throws when the owners are not known.
 */
export async function readTokenPayments(
  connection: Connection,
  paidInto: TokenDestination[]
): Promise<TokenPayment[]> {
  const seen = new Set<string>();
  const destinations = paidInto.filter(({ account }) => !seen.has(account) && seen.add(account));
  const addresses = destinations.flatMap(({ address }) => (address ? [address] : []));
  let infos: (AccountInfo<Buffer> | null)[];
  try {
    infos = await getMultipleAccountsInfoChunked(connection, addresses);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not read who gets the tokens, so this was not sent: ${detail}`);
  }
  const byAccount = new Map(addresses.map((address, i) => [address.toBase58(), infos[i]]));
  return destinations.map((destination) =>
    destination.address
      ? readPayment(destination, byAccount.get(destination.account) ?? null)
      : { account: destination.account, owner: null, settled: false }
  );
}

/**
 * Asks about each token account that can still get another owner, right before a
 * member signs. It reads the owners again after every answer, so an answer only
 * counts for the owner it was given for. `accepted` keeps the answers between calls.
 */
export async function confirmTokenPayments(
  connection: Connection,
  destinations: TokenDestination[],
  ask: (payments: TokenPayment[]) => Promise<boolean>,
  accepted: Set<string> = new Set()
): Promise<void> {
  const answerKey = ({ account, owner }: TokenPayment) => `${account} ${owner}`;
  for (;;) {
    const payments = await readTokenPayments(connection, destinations);
    const open = payments.filter((p) => !p.settled && !accepted.has(answerKey(p)));
    if (open.length === 0) return;
    if (!(await ask(open))) throw new Error('You did not continue, so this was not sent.');
    open.forEach((payment) => accepted.add(answerKey(payment)));
  }
}

/**
 * Why a queued transaction must not go in one signature with others, where
 * nobody can be asked about its token accounts. Null when it can.
 */
export async function paymentBlocker(
  connection: Connection,
  loadDestinations: () => Promise<TokenDestination[]> | TokenDestination[]
): Promise<string | null> {
  try {
    const payments = await readTokenPayments(connection, await loadDestinations());
    if (payments.every((payment) => payment.settled)) return null;
    return 'It pays tokens into an account that can still get another owner.';
  } catch (error) {
    console.warn('Failed to check who gets the tokens:', error);
    return 'Could not check who gets its tokens.';
  }
}
