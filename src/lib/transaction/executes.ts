import * as multisig from '@sqds/multisig';
import type {
  AddressLookupTableAccount,
  Connection,
  PublicKey,
  TransactionInstruction,
} from '@solana/web3.js';
import { loadSquadsTransaction } from '../squadsAccounts';
import type { SquadsTransaction } from '../squadsAccounts';
import { spendingLimitAccountsForActions } from '../spendingLimits';
import { tokenDestinations } from './tokenPayments';
import type { TokenDestination } from './tokenPayments';

export interface ExecuteTarget {
  connection: Connection;
  multisigPda: PublicKey;
  transactionIndex: number;
  programId: PublicKey;
  /** The member who executes. */
  member: PublicKey;
}

/** One execute to send: the instruction plus the lookup tables it needs to fit. */
export interface Execute {
  instruction: TransactionInstruction;
  lookupTableAccounts: AddressLookupTableAccount[];
  /** The token accounts it pays into, given what the executes before it do. */
  destinations: TokenDestination[];
  /** The same once the executes before it have run, so that the chain says who owns them. */
  destinationsNow: TokenDestination[];
}

export interface PreparedExecutes {
  /** One execute, or one for each transaction left in a Squads batch, in order. */
  executes: Execute[];
  /** See programsSignedBy. Covers all of `executes`. */
  signedPrograms: string[];
  /** Token accounts that have another owner after `executes`. */
  ownerChanges: string[];
}

/**
 * Programs that the message calls with `member`'s own signature.
 *
 * The member signs the execute, and the Squads program passes that signature on
 * to every inner instruction whose account list names the member in one of the
 * message's signer positions (executable_transaction_message.rs). Such a program
 * can do anything the member's wallet can, such as move its funds.
 *
 * The execute instruction itself cannot answer this: the member is always a
 * signer of it. Throws when a key is missing, so an unknown never looks safe.
 */
export function programsSignedBy(
  member: PublicKey,
  message: multisig.generated.VaultTransactionMessage,
  lookupTables: AddressLookupTableAccount[]
): string[] {
  const tables = new Map(lookupTables.map((t) => [t.key.toBase58(), t.state.addresses]));
  const loaded = (kind: 'writableIndexes' | 'readonlyIndexes') =>
    message.addressTableLookups.flatMap((lookup) =>
      Array.from(lookup[kind], (i) => tables.get(lookup.accountKey.toBase58())?.[i])
    );
  // The program's order: static keys, then the writable keys of every table,
  // then the read-only keys of every table.
  const keys = [...message.accountKeys, ...loaded('writableIndexes'), ...loaded('readonlyIndexes')];
  const keyAt = (index: number): PublicKey => {
    const key = keys[index];
    if (!key) throw new Error('An account of this transaction could not be read.');
    return key;
  };

  const programs = message.instructions
    .filter((ix) =>
      Array.from(ix.accountIndexes).some((i) => i < message.numSigners && keyAt(i).equals(member))
    )
    .map((ix) => keyAt(ix.programIdIndex).toBase58());
  return [...new Set(programs)];
}

/** The programs that a member agreed to lend their wallet's signature to. */
export interface SignatureConsent {
  member: string;
  programs: string[];
}

export function consentCovers(
  consent: SignatureConsent | null,
  member: PublicKey,
  signedPrograms: string[]
): boolean {
  if (signedPrograms.length === 0) return true;
  return (
    consent?.member === member.toBase58() &&
    signedPrograms.every((program) => consent.programs.includes(program))
  );
}

/** Adds who gets the tokens, from the lookup tables that the executes already loaded. */
function withDestinations(
  parts: (Pick<Execute, 'instruction' | 'lookupTableAccounts'> & {
    message: multisig.generated.VaultTransactionMessage;
  })[]
): Pick<PreparedExecutes, 'executes' | 'ownerChanges'> {
  const tables = new Map(
    parts
      .flatMap((part) => part.lookupTableAccounts)
      .map((t) => [t.key.toBase58(), { addresses: t.state.addresses }])
  );
  const changed = new Map<string, string>();
  const destinations = tokenDestinations(
    parts.map((part) => part.message),
    tables,
    changed
  );
  return {
    executes: parts.map(({ message, instruction, lookupTableAccounts }, i) => ({
      instruction,
      lookupTableAccounts,
      destinations: destinations[i],
      destinationsNow: tokenDestinations([message], tables)[0],
    })),
    ownerChanges: [...changed.keys()],
  };
}

/**
 * The execute instructions of an approved transaction. A Squads batch is read
 * to its end first, so the caller knows what every part does before it sends one.
 */
export async function prepareExecutes(
  transaction: SquadsTransaction,
  { connection, multisigPda, transactionIndex, programId, member }: ExecuteTarget
): Promise<PreparedExecutes> {
  const index = BigInt(transactionIndex);

  if (transaction.kind === 'config') {
    const instruction = multisig.instructions.configTransactionExecute({
      multisigPda,
      member,
      rentPayer: member,
      transactionIndex: index,
      spendingLimits: spendingLimitAccountsForActions(
        transaction.account.actions,
        multisigPda,
        programId
      ),
      programId,
    });
    return {
      executes: [{ instruction, lookupTableAccounts: [], destinations: [], destinationsNow: [] }],
      signedPrograms: [],
      ownerChanges: [],
    };
  }

  if (transaction.kind === 'vault') {
    const execute = await multisig.instructions.vaultTransactionExecute({
      connection: connection as any,
      multisigPda,
      member,
      transactionIndex: index,
      programId,
    });
    const { message } = transaction.account;
    return {
      ...withDestinations([{ message, ...execute }]),
      signedPrograms: programsSignedBy(member, message, execute.lookupTableAccounts),
    };
  }

  const { executedTransactionIndex, size } = transaction.account;
  const parts = await Promise.all(
    Array.from({ length: size - executedTransactionIndex }, async (_, i) => {
      const inner = { multisigPda, transactionIndex: executedTransactionIndex + 1 + i, programId };
      const [address] = multisig.getBatchTransactionPda({ ...inner, batchIndex: index });
      const [{ message }, execute] = await Promise.all([
        multisig.accounts.VaultBatchTransaction.fromAccountAddress(connection as any, address),
        multisig.instructions.batchExecuteTransaction({
          ...inner,
          connection: connection as any,
          member,
          batchIndex: index,
        }),
      ]);
      return {
        ...execute,
        message,
        signedPrograms: programsSignedBy(member, message, execute.lookupTableAccounts),
      };
    })
  );
  return {
    ...withDestinations(parts),
    signedPrograms: [...new Set(parts.flatMap((part) => part.signedPrograms))],
  };
}

/** Reads the transaction and prepares its executes. Throws when it cannot be read. */
export async function loadExecutes(target: ExecuteTarget): Promise<PreparedExecutes> {
  const { connection, multisigPda, transactionIndex, programId } = target;
  const [transactionPda] = multisig.getTransactionPda({
    multisigPda,
    index: BigInt(transactionIndex),
    programId,
  });
  const transaction = await loadSquadsTransaction(connection, transactionPda, programId);
  if (!transaction) throw new Error('This transaction no longer exists on chain.');
  return prepareExecutes(transaction, target);
}
