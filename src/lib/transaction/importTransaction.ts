'use client';
import * as multisig from '@sqds/multisig';
import { Connection, PublicKey, TransactionMessage, VersionedMessage } from '@solana/web3.js';
import { decodeAndDeserialize } from './decodeAndDeserialize';
import { importProblem, reviewImport } from './importReview';
import { WalletContextState } from '@solana/wallet-adapter-react';
import { loadLookupTables } from './getAccountsForSimulation';
import { signSendAndConfirmV0 } from '~/lib/transaction/signSendAndConfirm';
import { toastSteps } from '~/lib/transaction/toastSteps';
import { withProposal } from '~/lib/transaction/proposalInstructions';

export const importTransaction = async (
  tx: string,
  connection: Connection,
  multisigPda: string,
  programId: string,
  vaultIndex: number,
  wallet: WalletContextState,
  approve: boolean
) => {
  if (!wallet.publicKey) {
    throw 'Please connect your wallet.';
  }
  try {
    const { message, version } = decodeAndDeserialize(tx);

    const [vault] = multisig.getVaultPda({
      multisigPda: new PublicKey(multisigPda),
      index: vaultIndex,
      programId: programId ? new PublicKey(programId) : multisig.PROGRAM_ID,
    });
    const problem = importProblem(reviewImport(message, vault, wallet.publicKey));
    if (problem) throw problem;

    const multisigInfo = await multisig.accounts.Multisig.fromAccountAddress(
      // @ts-ignore
      connection,
      new PublicKey(multisigPda)
    );

    const transactionMessage = new TransactionMessage(message);

    const addressLookupTableAccounts =
      version === 0
        ? await loadLookupTables(connection, transactionMessage.compileToV0Message())
        : [];

    const transactionIndex = Number(multisigInfo.transactionIndex) + 1;
    const transactionIndexBN = BigInt(transactionIndex);

    const multisigTransactionIx = multisig.instructions.vaultTransactionCreate({
      multisigPda: new PublicKey(multisigPda),
      creator: wallet.publicKey,
      ephemeralSigners: 0,
      // @ts-ignore
      transactionMessage: transactionMessage,
      transactionIndex: transactionIndexBN,
      addressLookupTableAccounts,
      rentPayer: wallet.publicKey,
      vaultIndex: vaultIndex,
      programId: programId ? new PublicKey(programId) : multisig.PROGRAM_ID,
    });
    const proposalIxs = withProposal(multisigTransactionIx, {
      multisigPda: new PublicKey(multisigPda),
      creator: wallet.publicKey,
      transactionIndex: transactionIndexBN,
      programId: programId ? new PublicKey(programId) : multisig.PROGRAM_ID,
      approve,
    });

    // Priority fee, sized compute budget, fresh blockhash, sign, then rebroadcast
    // until confirmed or expired. Throws with a message that says whether it landed.
    await signSendAndConfirmV0(connection, wallet, proposalIxs, {
      label: 'importTransaction',
      onStep: toastSteps(),
    });
  } catch (error: any) {
    console.error(error);

    // Parse Anchor error codes for better user feedback
    if (error?.toString?.().includes('0x1784') || error?.toString?.().includes('6020')) {
      throw 'This multisig is controlled by an external program. Config transactions are not supported for controlled multisigs.';
    }
    if (error?.toString?.().includes('NotSupportedForControlled')) {
      throw 'This operation is not supported for controlled multisigs.';
    }
    if (error?.toString?.().includes('custom program error')) {
      // Extract the error code if possible
      const match = error.toString().match(/custom program error: (0x[0-9a-fA-F]+)/);
      if (match) {
        throw `Transaction failed with error code ${match[1]}. Check the console for details.`;
      }
    }

    throw error;
  }
};
