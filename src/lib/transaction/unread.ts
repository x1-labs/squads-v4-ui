import type { DecodedTransaction } from './simpleDecoder';

/**
 * The parts of a transaction that this app could not read, one line each. Empty
 * when everything was read. An approver must know about these, because the app
 * cannot say everything that the transaction does.
 */
export function unreadParts({ error, instructions }: DecodedTransaction): string[] {
  if (error) return [`The whole transaction. ${error}`];
  return instructions.flatMap((instruction, i) => {
    if (!instruction.isPartlyUnread) return [];
    const { batchTransaction: batch, programId, programName, instructionTitle } = instruction;
    const place = batch ? `, batch transaction ${batch.number} of ${batch.size}` : '';
    const title = instructionTitle || instruction.instructionName;
    const isUnknownProgram = programName === 'Unknown Program' && programId !== 'Unknown';
    const program = isUnknownProgram ? `${programName} ${programId}` : programName;
    return [`Instruction #${i + 1}${place}: ${title} (${program})`];
  });
}
