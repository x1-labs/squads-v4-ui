'use client';
import { toast } from 'sonner';
import { decodeAndDeserialize } from './decodeAndDeserialize';
import { Connection, PublicKey, VersionedTransaction } from '@solana/web3.js';
import { MintLayout } from '@solana/spl-token';
import { WalletContextState } from '@solana/wallet-adapter-react';
import { getAccountsForSimulation } from './getAccountsForSimulation';
import { BalanceChange, balanceChanges } from './importReview';

/** Simulates an encoded message and returns the balances and owners it changes. */
export const simulateEncodedTransaction = async (
  tx: string,
  connection: Connection,
  wallet: WalletContextState
): Promise<BalanceChange[]> => {
  if (!wallet.publicKey) {
    throw 'Please connect your wallet.';
  }
  try {
    const { message } = decodeAndDeserialize(tx);

    const transaction = new VersionedTransaction(message.compileToV0Message());

    const keys = await getAccountsForSimulation(connection, transaction);

    toast.loading('Simulating...', {
      id: 'simulation',
    });
    const before = await connection.getMultipleAccountsInfo(
      keys.map((key) => new PublicKey(key)),
      'finalized'
    );
    const { value } = await connection.simulateTransaction(transaction, {
      sigVerify: false,
      replaceRecentBlockhash: true,
      commitment: 'finalized',
      accounts: {
        encoding: 'base64',
        addresses: keys,
      },
    });

    if (value.err) {
      console.error(value.err);
      throw 'Simulation failed';
    }
    if (!value.accounts) {
      throw 'The RPC did not say what the transaction changes.';
    }
    const after = value.accounts.map(
      (account) =>
        account && {
          lamports: account.lamports,
          owner: new PublicKey(account.owner),
          data: Buffer.from(account.data[0], 'base64'),
        }
    );
    return await addDecimals(connection, balanceChanges(keys, before, after));
  } catch (error: any) {
    console.error(error);
    throw new Error(error);
  }
};

/** Adds the decimals of each token. A token whose mint cannot be read stays without them. */
async function addDecimals(
  connection: Connection,
  changes: BalanceChange[]
): Promise<BalanceChange[]> {
  const mints = [...new Set(changes.flatMap(({ token }) => token?.mint ?? []))];
  if (mints.length === 0) return changes;
  const infos = await connection
    .getMultipleAccountsInfo(mints.map((mint) => new PublicKey(mint)))
    .catch(() => []);
  const decimals = new Map(
    mints.flatMap((mint, i): [string, number][] => {
      const data = infos[i]?.data;
      return data && data.length >= MintLayout.span
        ? [[mint, MintLayout.decode(data).decimals]]
        : [];
    })
  );
  return changes.map(({ token, ...change }) =>
    token ? { ...change, token: { ...token, decimals: decimals.get(token.mint) } } : change
  );
}
