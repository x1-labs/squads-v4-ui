import React, { useState, useEffect } from 'react';
import { Connection, PublicKey } from '@solana/web3.js';
import { Copy } from 'lucide-react';
import { toast } from 'sonner';
import { getDecoderInstance } from '../lib/transaction/decoderInstance';
import { DecodedTransaction, DecodedInstruction } from '../lib/transaction/simpleDecoder';
import type { VaultMessage } from '../lib/transaction/messageAccounts';
import * as multisig from '@sqds/multisig';
import { formatInstructionValue } from '../lib/utils/formatters';
import { registry } from '../lib/registry';
import '../registry'; // Ensure registrations are loaded
import { ErrorBoundary } from './ErrorBoundary';
import { ProposalStatusProvider } from './instructions/summaries/proposalStatus';

interface StoredTransactionProps {
  multisigPda: PublicKey;
  transactionIndex: bigint;
  programId?: PublicKey;
  message?: undefined;
}

/** A message that is not on chain yet. Pass the same object until it changes. */
interface MessageProps {
  message: VaultMessage;
  multisigPda?: undefined;
  transactionIndex?: undefined;
  programId?: undefined;
}

type TransactionDecoderProps = (StoredTransactionProps | MessageProps) & {
  connection: Connection;
  /** Proposal status (`Active`, `Executed`, …); summaries skip preflight once final. */
  proposalStatus?: string;
  /**
   * Called with what this component shows now, or with null while it shows
   * nothing yet. Pass the same function until something else should get it.
   */
  onShown?: (shown: DecodedTransaction | null) => void;
};

const BASE58_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** A full address that wraps, with a button to copy it. Text that is no address shows in red. */
const FullAddress: React.FC<{ address: string }> = ({ address }) => {
  if (!BASE58_ADDRESS.test(address)) {
    return <span className="break-all text-xs text-destructive">{address}</span>;
  }
  return (
    <span className="inline-flex items-center gap-1">
      <code className="break-all rounded bg-muted px-1.5 py-0.5 text-xs">{address}</code>
      <button
        onClick={() => {
          navigator.clipboard.writeText(address);
          toast.success('Address copied to clipboard');
        }}
        className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        title="Copy address"
      >
        <Copy className="h-3 w-3" />
      </button>
    </span>
  );
};

export const TransactionDecoder: React.FC<TransactionDecoderProps> = ({
  connection,
  multisigPda,
  transactionIndex,
  programId = multisig.PROGRAM_ID,
  message,
  proposalStatus,
  onShown,
}) => {
  const [decodedTx, setDecodedTx] = useState<DecodedTransaction | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedInstructions, setExpandedInstructions] = useState<Set<number>>(new Set());

  useEffect(() => {
    // A slow result for an earlier transaction must not show under the current number
    let isCurrent = true;

    const decodeTransaction = async () => {
      setLoading(true);
      setError(null);
      setDecodedTx(null);

      try {
        const decoder = getDecoderInstance(connection);
        const decoded = message
          ? await decoder.decodeVaultTransactionMessage(message)
          : await decoder.decodeVaultTransaction(multisigPda, transactionIndex, programId);
        if (!isCurrent) return;

        if (decoded.error) {
          setError(decoded.error);
        } else {
          setDecodedTx(decoded);
          // Auto-expand if there's only one instruction
          setExpandedInstructions(new Set(decoded.instructions.length === 1 ? [0] : []));
        }
      } catch (err) {
        console.error('Failed to decode transaction:', err);
        if (!isCurrent) return;
        setError(err instanceof Error ? err.message : 'Failed to decode transaction');
      } finally {
        if (isCurrent) setLoading(false);
      }
    };

    decodeTransaction();
    return () => {
      isCurrent = false;
    };
  }, [connection, multisigPda, transactionIndex, programId, message]);

  useEffect(() => {
    if (!onShown) return;
    if (loading) onShown(null);
    else onShown(error ? { instructions: [], signers: [], error } : decodedTx);
    return () => onShown(null);
  }, [onShown, loading, error, decodedTx]);

  const toggleInstruction = (index: number) => {
    const newExpanded = new Set(expandedInstructions);
    if (newExpanded.has(index)) {
      newExpanded.delete(index);
    } else {
      newExpanded.add(index);
    }
    setExpandedInstructions(newExpanded);
  };

  const getInstructionSummary = (
    instruction: DecodedInstruction,
    priorInstructions: DecodedInstruction[]
  ): React.ReactNode | null => {
    // A summary would compare or look up an address that is not one
    if (instruction.accounts.some((account) => account.isUnresolved)) return null;

    // Look up the summary component in the registry
    const SummaryComponent = registry.getInstructionSummary(
      instruction.programId,
      instruction.instructionName
    );

    if (SummaryComponent) {
      return (
        <ErrorBoundary
          fallback={
            <p className="text-sm text-destructive">
              The summary of this instruction could not be shown. Open the instruction to check its
              accounts and arguments.
            </p>
          }
        >
          <ProposalStatusProvider
            status={instruction.batchTransaction?.isExecuted ? 'Executed' : proposalStatus}
          >
            <SummaryComponent
              instruction={instruction}
              connection={connection}
              priorInstructions={priorInstructions}
            />
          </ProposalStatusProvider>
        </ErrorBoundary>
      );
    }

    return null;
  };

  const renderInstruction = (instruction: DecodedInstruction, index: number) => {
    const isExpanded = expandedInstructions.has(index);
    const { batchTransaction } = instruction;
    // Executed transactions of a batch already changed the state on chain
    const priorInstructions = (decodedTx?.instructions.slice(0, index) ?? []).filter(
      (prior) =>
        !prior.batchTransaction?.isExecuted ||
        prior.batchTransaction.number === batchTransaction?.number
    );
    const instructionSummary = getInstructionSummary(instruction, priorInstructions);

    return (
      <div key={index} className="mb-4 rounded-lg border border-border bg-muted/50 p-3 sm:p-4">
        <div
          className="flex cursor-pointer items-start justify-between"
          onClick={() => toggleInstruction(index)}
        >
          <div className="flex-1">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-muted-foreground">
                Instruction #{index + 1}
              </span>
              {batchTransaction && (
                <span className="rounded bg-muted px-2 py-0.5 text-xs font-medium text-foreground">
                  Batch transaction {batchTransaction.number} of {batchTransaction.size}
                  {batchTransaction.isExecuted && ' (executed)'}
                </span>
              )}
              <span className="text-sm text-primary">{instruction.programName}</span>
            </div>
            <h3 className="text-lg font-semibold text-foreground">
              {instruction.instructionTitle || instruction.instructionName}
            </h3>
            {instruction.warnings && instruction.warnings.length > 0 && (
              <ul className="mt-3 space-y-1 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                {instruction.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            )}
            {instructionSummary && (
              <div className="mt-3 rounded-lg border border-blue-500/20 bg-blue-500/10 p-3">
                {instructionSummary}
              </div>
            )}
          </div>
          <button className="text-muted-foreground hover:text-foreground">
            {isExpanded ? '▼' : '▶'}
          </button>
        </div>

        {isExpanded && (
          <div className="mt-4 space-y-4">
            {/* Program ID */}
            <div>
              <h4 className="mb-1 text-sm font-semibold text-muted-foreground">Program ID</h4>
              <FullAddress address={instruction.programId} />
            </div>

            {/* Arguments */}
            {Object.keys(instruction.args).length > 0 && (
              <div>
                <h4 className="mb-2 text-sm font-semibold text-muted-foreground">Arguments</h4>
                <div className="space-y-2">
                  {Object.entries(instruction.args).map(([key, value]) => (
                    <div key={key} className="flex flex-col">
                      <span className="text-xs font-medium text-foreground sm:text-sm">{key}:</span>
                      <pre className="mt-1 overflow-x-auto whitespace-pre-wrap rounded bg-muted p-2 text-xs">
                        {formatInstructionValue(value, key)}
                      </pre>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Accounts */}
            {instruction.accounts.length > 0 && (
              <div>
                <h4 className="mb-2 text-sm font-semibold text-muted-foreground">Accounts</h4>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-xs sm:text-sm">
                    <thead>
                      <tr className="border-b border-border">
                        <th className="px-1 py-2 text-left sm:px-2">#</th>
                        <th className="px-1 py-2 text-left sm:px-2">Name</th>
                        <th className="px-1 py-2 text-left sm:px-2">Address</th>
                        <th className="px-1 py-2 text-center sm:px-2">Signer</th>
                        <th className="px-1 py-2 text-center sm:px-2">Writable</th>
                      </tr>
                    </thead>
                    <tbody>
                      {instruction.accounts.map((account, idx) => (
                        <tr key={idx} className="border-b border-border">
                          <td className="px-1 py-2 sm:px-2">{idx + 1}</td>
                          <td className="px-1 py-2 font-medium sm:px-2">
                            {account.name || `Account ${idx + 1}`}
                          </td>
                          <td className="min-w-[10rem] px-1 py-2 sm:px-2">
                            <FullAddress address={account.pubkey} />
                          </td>
                          <td className="px-1 py-2 text-center sm:px-2">
                            {account.isSigner ? (
                              <span className="text-green-500">✓</span>
                            ) : (
                              <span className="text-muted-foreground/50">-</span>
                            )}
                          </td>
                          <td className="px-1 py-2 text-center sm:px-2">
                            {account.isWritable ? (
                              <span className="text-green-500">✓</span>
                            ) : (
                              <span className="text-muted-foreground/50">-</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Raw Data */}
            {instruction.rawData && (
              <div>
                <h4 className="mb-1 text-sm font-semibold text-muted-foreground">
                  Raw Data ({instruction.rawData.length / 2} bytes)
                </h4>
                <code className="block break-all rounded bg-muted px-2 py-1 text-xs">
                  {instruction.rawData}
                </code>
              </div>
            )}

            {/* Inner Instructions */}
            {instruction.innerInstructions && instruction.innerInstructions.length > 0 && (
              <div>
                <h4 className="mb-2 text-sm font-semibold text-muted-foreground">
                  Inner Instructions ({instruction.innerInstructions.length})
                </h4>
                <div className="ml-4 space-y-2">
                  {instruction.innerInstructions.map((innerIx, innerIdx) => (
                    <div key={innerIdx} className="border-l-2 border-border pl-4">
                      <div className="text-sm">
                        <span className="font-medium">{innerIx.programName}</span>
                        {' - '}
                        <span className="text-muted-foreground">{innerIx.instructionTitle}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  if (loading) {
    return (
      <div className="p-4 text-center">
        <div className="inline-block h-8 w-8 animate-spin rounded-full border-b-2 border-primary"></div>
        <p className="mt-2 text-sm text-muted-foreground">Decoding transaction...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-destructive/20 bg-destructive/10 p-4">
        <h3 className="mb-2 font-semibold text-destructive">Error Decoding Transaction</h3>
        <p className="text-sm text-destructive/80">{error}</p>
      </div>
    );
  }

  if (!decodedTx) {
    return (
      <div className="p-4 text-center text-muted-foreground">No transaction data available</div>
    );
  }

  return (
    <div className="p-4">
      <div className="mb-6">
        <h2 className="mb-4 text-xl font-bold text-foreground">
          {message ? 'Transaction to propose' : `Transaction #${transactionIndex} Details`}
        </h2>
        <p className="mb-2 text-sm text-muted-foreground">
          Decoded instructions and transaction information
        </p>
      </div>

      {/* Transaction Overview */}
      <div className="mb-6 rounded-lg border border-border bg-card p-3 sm:p-4">
        <h3 className="mb-3 font-semibold text-foreground">Transaction Overview</h3>
        <div className="space-y-3 text-sm md:grid md:grid-cols-2 md:gap-4 md:space-y-0">
          {decodedTx.feePayer && (
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center">
              <span className="font-medium text-muted-foreground">Fee Payer:</span>
              <FullAddress address={decodedTx.feePayer} />
            </div>
          )}
          {decodedTx.signers.length > 0 && (
            <div>
              <span className="font-medium text-muted-foreground">Signers:</span>
              <span className="ml-2">{decodedTx.signers.length}</span>
            </div>
          )}
          {decodedTx.recentBlockhash && (
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center">
              <span className="font-medium text-muted-foreground">Recent Blockhash:</span>
              <code className="rounded bg-muted px-2 py-1 text-xs sm:ml-2">
                <span className="inline sm:hidden">
                  {decodedTx.recentBlockhash.slice(0, 12)}...
                </span>
                <span className="hidden sm:inline">
                  {decodedTx.recentBlockhash.slice(0, 16)}...
                </span>
              </code>
            </div>
          )}
          {decodedTx.computeUnits && (
            <div>
              <span className="font-medium text-muted-foreground">Compute Units:</span>
              <span className="ml-2">{decodedTx.computeUnits.toLocaleString()}</span>
            </div>
          )}
        </div>

        {/* Signers List */}
        {decodedTx.signers.length > 0 && (
          <div className="mt-4">
            <h4 className="mb-2 text-sm font-semibold text-muted-foreground">Required Signers</h4>
            <div className="space-y-1">
              {decodedTx.signers.map((signer, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">#{idx + 1}</span>
                  <FullAddress address={signer} />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Instructions */}
      <div>
        <h3 className="mb-3 font-semibold">Instructions ({decodedTx.instructions.length})</h3>
        {decodedTx.instructions.map((instruction, index) => renderInstruction(instruction, index))}
      </div>
    </div>
  );
};
