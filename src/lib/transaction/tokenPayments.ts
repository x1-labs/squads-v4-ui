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
  AuthorityType,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  TokenInstruction,
  TransferFeeInstruction,
} from '@solana/spl-token';
import * as multisig from '@sqds/multisig';
import { PublicKey } from '@solana/web3.js';
import type { AccountInfo, Connection } from '@solana/web3.js';
import { getMultipleAccountsInfoChunked } from '../proposals';
import { loadSquadsTransaction } from '../squadsAccounts';
import type { SquadsTransaction } from '../squadsAccounts';
import { isAssociatedAccount, readTokenAccount } from '../token/tokenDestination';
import { accountAt, loadLookupTables, resolveMessageAccounts } from './messageAccounts';
import type { LookupTable, VaultMessage } from './messageAccounts';

/** A token account that an instruction pays into. */
export interface TokenDestination {
  account: string;
  address: PublicKey;
  /** The wallet for which an earlier instruction creates the account. */
  createdFor: string | null;
  /** Why the owner on chain says nothing about who gets the tokens, as a sentence. */
  problem: string | null;
}

/** One account can be paid both before and after its owner changes, which are two payments. */
const destinationKey = ({ account, problem }: Pick<TokenDestination, 'account' | 'problem'>) =>
  `${account} ${problem}`;

export interface TokenPayment {
  account: string;
  /** The owner now. Null when that is not known, and `problem` says why. */
  owner: string | null;
  problem: string | null;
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

/** What an instruction of a token program does to the owner of its first account, if anything. */
function ownerChange(data: Uint8Array | number[]): string | null {
  switch (data[0]) {
    case TokenInstruction.SetAuthority: {
      if (data[1] !== AuthorityType.AccountOwner) return null;
      const owner = data[2] === 1 && data.length >= 35 ? Uint8Array.from(data).slice(3, 35) : null;
      const to = owner ? new PublicKey(owner).toBase58() : 'another owner';
      return `An earlier instruction in this proposal gives this token account to ${to}.`;
    }
    case TokenInstruction.CloseAccount:
      return 'An earlier instruction in this proposal closes this token account.';
    case TokenInstruction.InitializeAccount:
    case TokenInstruction.InitializeAccount2:
    case TokenInstruction.InitializeAccount3:
      return 'An earlier instruction in this proposal sets the owner of this token account.';
    default:
      return null;
  }
}

/**
 * The token accounts that each message pays into. The messages run in this order.
 * What could not be read is listed too, so that it never passes as paying nobody.
 * `changed` receives the accounts that have another owner afterwards, with the reason.
 */
export function tokenDestinations(
  messages: VaultMessage[],
  tables: Map<string, LookupTable>,
  changed: Map<string, string> = new Map()
): TokenDestination[][] {
  const createdFor = new Map<string, string>();
  return messages.map((message) => {
    const accounts = resolveMessageAccounts(message, tables);
    const found = new Map<string, TokenDestination>();
    for (const { programIdIndex, accountIndexes, data } of message.instructions) {
      const { pubkey: program, unresolved: unknownProgram } = accountAt(accounts, programIdIndex);
      const at = (position: number) => accountAt(accounts, accountIndexes[position]);
      const list = (address: PublicKey, unreadable: string | null) => {
        const account = address.toBase58();
        const problem = unreadable ?? changed.get(account) ?? null;
        const destination = {
          account,
          address,
          createdFor: createdFor.get(account) ?? null,
          problem,
        };
        if (!found.has(destinationKey(destination))) {
          found.set(destinationKey(destination), destination);
        }
      };

      if (unknownProgram) {
        list(
          program,
          `The program of an instruction is not known, so it can pay anyone. ${unknownProgram}`
        );
        continue;
      }
      // [payer, account, wallet, ...]. It fails unless the account ends up as the
      // wallet's associated token account, so it settles the owner again.
      if (program.equals(ASSOCIATED_TOKEN_PROGRAM_ID)) {
        const account = at(1).pubkey.toBase58();
        const wallet = at(2);
        if (wallet.unresolved) {
          createdFor.delete(account);
          changed.set(
            account,
            `This proposal creates this token account for a wallet that is not known. ${wallet.unresolved}`
          );
        } else {
          createdFor.set(account, wallet.pubkey.toBase58());
          changed.delete(account);
        }
        continue;
      }
      if (!program.equals(TOKEN_PROGRAM_ID) && !program.equals(TOKEN_2022_PROGRAM_ID)) continue;

      const change = ownerChange(data);
      const position = change ? 0 : destinationIndex(data);
      if (position === null) continue;
      const { pubkey, unresolved } = at(position);
      if (unresolved) {
        list(pubkey, unresolved);
      } else if (change) {
        createdFor.delete(pubkey.toBase58());
        changed.set(pubkey.toBase58(), change);
      } else {
        list(pubkey, null);
      }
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
  { account, createdFor, problem }: TokenDestination,
  info: AccountInfo<Buffer> | null
): TokenPayment {
  if (problem) return { account, owner: null, problem, settled: false };
  const current = readTokenAccount(account, info);
  if (current === null && createdFor) {
    return { account, owner: createdFor, problem: null, settled: true };
  }
  if (!info || current === null || current === 'not-a-token-account') {
    const missing = 'There is no token account at this address now.';
    return { account, owner: null, problem: missing, settled: false };
  }
  const { owner, mint } = current;
  return {
    account,
    owner,
    problem: null,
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
  const destinations = paidInto.filter((destination) => {
    const key = destinationKey(destination);
    return !seen.has(key) && seen.add(key);
  });
  const addresses = destinations.filter((d) => !d.problem).map((d) => d.address);
  let infos: (AccountInfo<Buffer> | null)[];
  try {
    infos = await getMultipleAccountsInfoChunked(connection, addresses);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not read who gets the tokens, so this was not sent: ${detail}`);
  }
  const byAccount = new Map(addresses.map((address, i) => [address.toBase58(), infos[i]]));
  return destinations.map((destination) =>
    readPayment(destination, byAccount.get(destination.account) ?? null)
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
  const answerKey = ({ account, owner, problem }: TokenPayment) => `${account} ${owner} ${problem}`;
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
    return 'It is not certain who gets its tokens.';
  } catch (error) {
    console.warn('Failed to check who gets the tokens:', error);
    return 'Could not check who gets its tokens.';
  }
}
