import { Connection, PublicKey } from '@solana/web3.js';
import * as multisig from '@sqds/multisig';
import { BorshInstructionCoder } from '@coral-xyz/anchor';
import { checkAnchorData } from '../idls/anchorData';
import { idlManager } from '../idls/idlManager';
import { IdlFormat, isAnchorCompatible } from '../idls/idlFormats';
import { InstructionData } from './instructionTypes';
import { decodeNative } from './native/decode';
import { COMPUTE_BUDGET_PROGRAM } from './native/computeBudget';
import { LOADER_PROGRAM } from './native/loader';
import { STAKE_PROGRAM } from './native/stake';
import { SYSTEM_PROGRAM } from './native/system';
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM, tokenAccountName } from './native/token';
import { VOTE_PROGRAM } from './native/vote';
import { formatInstructionTitle } from '../utils/instructionFormatters';
import { getNativeSymbol } from '../network';
import { loadSquadsTransaction } from '../squadsAccounts';
import { MAX_BATCH_TRANSACTIONS, loadBatchTransactions } from './batchTransactions';
import { decodeConfigAction, isUnreadAction } from './configAction';
import { accountAt, loadLookupTables, resolveMessageAccounts } from './messageAccounts';
import type { LookupTable, MessageAccount, VaultMessage } from './messageAccounts';

const NOT_DECODED =
  'This app could not decode this instruction, so it cannot say what it does. Check the program, the accounts and the raw data before you approve.';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Warning for data that goes on after the last argument that the IDL has. */
function unreadBytesWarning(count: number): string[] {
  if (count === 0) return [];
  return [
    `The data has ${count} more bytes after the arguments that this app knows. The program may use them, so check the raw data.`,
  ];
}

export interface DecodedInstruction {
  programId: string;
  programName: string;
  instructionName: string;
  instructionTitle?: string; // Human-friendly formatted title
  data?: InstructionData;
  innerInstructions?: DecodedInstruction[];
  accounts: Array<{
    name?: string;
    pubkey: string;
    isSigner: boolean;
    isWritable: boolean;
    /** The address could not be read, and `pubkey` is text that says so. */
    isUnresolved?: boolean;
  }>;
  args: Record<string, any>;
  /** All of the instruction data, as hex. */
  rawData?: string;
  /** Set on the instructions of a batch: the transaction of the batch they belong to. */
  batchTransaction?: { number: number; size: number; isExecuted: boolean };
  /**
   * What an approver must know that the decoded fields do not show, such as an
   * address or argument that could not be read. Shown even when collapsed.
   */
  warnings?: string[];
  /**
   * The app could not read all of this instruction: its program, an address or a
   * part of its data. Not set for warnings about something that it did read.
   */
  isPartlyUnread?: boolean;
}

export interface DecodedTransaction {
  instructions: DecodedInstruction[];
  signers: string[];
  feePayer?: string;
  recentBlockhash?: string;
  computeUnits?: number;
  error?: string;
}

export class SimpleDecoder {
  private connection: Connection;
  private instructionCoders: Map<string, BorshInstructionCoder> = new Map();

  constructor(connection: Connection) {
    this.connection = connection;
    this.initializeCoders();
  }

  private resolveCustomTypes(idl: any): any {
    // Create a copy of the IDL to avoid modifying the original
    const resolvedIdl = JSON.parse(JSON.stringify(idl));

    // Build a type map for quick lookups
    const typeMap = new Map<string, any>();
    if (resolvedIdl.types) {
      resolvedIdl.types.forEach((type: any) => {
        if (type.name) {
          typeMap.set(type.name, type.type);
        }
      });
    }

    // Function to resolve a type reference
    const resolveType = (field: any): any => {
      if (field.type && typeof field.type === 'object') {
        if (field.type.defined && field.type.defined.name) {
          // This is a reference to a custom type
          const customType = typeMap.get(field.type.defined.name);
          if (customType) {
            // Replace the reference with the actual type
            return { ...field, type: customType };
          }
        } else if (field.type.option) {
          // Resolve option types
          return { ...field, type: { option: resolveType({ type: field.type.option }).type } };
        } else if (field.type.vec) {
          // Resolve vec types
          return { ...field, type: { vec: resolveType({ type: field.type.vec }).type } };
        }
      }
      return field;
    };

    // Resolve types in instructions
    if (resolvedIdl.instructions) {
      resolvedIdl.instructions = resolvedIdl.instructions.map((instruction: any) => {
        if (instruction.args && Array.isArray(instruction.args)) {
          return {
            ...instruction,
            args: instruction.args.map(resolveType),
          };
        }
        return instruction;
      });
    }

    // Resolve types in accounts
    if (resolvedIdl.accounts) {
      resolvedIdl.accounts = resolvedIdl.accounts.map((account: any) => {
        if (account.type && account.type.fields) {
          return {
            ...account,
            type: {
              ...account.type,
              fields: account.type.fields.map(resolveType),
            },
          };
        }
        return account;
      });
    }

    return resolvedIdl;
  }

  private initializeCoders() {
    // Load all IDLs and create instruction coders
    const idls = idlManager.getAllIdls();
    console.log(
      'Initializing decoders for programs:',
      idls.map((e) => ({
        name: e.name,
        id: e.programId,
        format: e.format,
      }))
    );

    for (const entry of idls) {
      try {
        // Skip Stake Program - it uses custom parsing due to native program format
        if (entry.programId === 'Stake11111111111111111111111111111111111111') {
          console.log(`⚠️ Skipping BorshInstructionCoder for ${entry.name} - using custom parser`);
          continue;
        }

        // Only create BorshInstructionCoder for Anchor-compatible IDLs
        if (isAnchorCompatible(entry.format) && entry.idl && entry.idl.instructions) {
          try {
            const coder = new BorshInstructionCoder(entry.idl);
            this.instructionCoders.set(entry.programId, coder);
            console.log(
              `✅ Created BorshInstructionCoder for ${entry.name} (format: ${entry.format})`
            );
          } catch (e: any) {
            console.warn(`❌ BorshInstructionCoder failed for ${entry.name}:`, {
              error: e.message || e.toString(),
              format: entry.format,
              idlName: entry.idl.name,
              idlVersion: entry.idl.version,
              hasInstructions: !!entry.idl.instructions,
              instructionCount: entry.idl.instructions?.length,
            });

            // Fallback: try with resolved types if direct approach fails
            try {
              const resolvedIdl = this.resolveCustomTypes(entry.idl);
              const coder = new BorshInstructionCoder(resolvedIdl);
              this.instructionCoders.set(entry.programId, coder);
              console.log(
                `✅ Created BorshInstructionCoder for ${entry.name} (with resolved types, format: ${entry.format})`
              );
            } catch (e2) {
              console.warn(`❌ BorshInstructionCoder still failed for ${entry.name}:`, e2);
            }
          }
        } else if (entry.format === IdlFormat.KINOBI && entry.parser) {
          console.log(`✅ Using Kinobi parser for ${entry.name}`);
        } else {
          console.log(`⚠️ No parser available for ${entry.name} (format: ${entry.format})`);
        }
      } catch (error) {
        console.warn(`❌ Failed to create parser for ${entry.name}:`, error);
      }
    }

    console.log('Parsers initialized:', {
      borshCoders: Array.from(this.instructionCoders.keys()),
      kinobiParsers: idls.filter((e) => e.format === IdlFormat.KINOBI).map((e) => e.programId),
    });
  }

  /**
   * Decode a transaction from the multisig vault
   */
  public async decodeVaultTransaction(
    multisigPda: PublicKey,
    transactionIndex: bigint,
    programId: PublicKey = multisig.PROGRAM_ID
  ): Promise<DecodedTransaction> {
    try {
      // Get the transaction PDA
      const [transactionPda] = multisig.getTransactionPda({
        multisigPda,
        index: transactionIndex,
        programId,
      });

      const transaction = await loadSquadsTransaction(this.connection, transactionPda, programId);
      if (!transaction) {
        return {
          instructions: [],
          signers: [],
          error: 'This transaction does not exist on chain. Its account may be closed already.',
        };
      }

      switch (transaction.kind) {
        case 'vault':
          return await this.decodeVaultTransactionMessage(transaction.account.message);
        case 'config':
          return this.decodeConfigTransaction(transaction.account, transactionIndex, programId);
        case 'batch':
          return await this.decodeBatchTransaction(
            transaction.account,
            multisigPda,
            transactionIndex,
            programId
          );
      }
    } catch (error) {
      console.error('Error decoding transaction:', error);
      return {
        instructions: [],
        signers: [],
        error: error instanceof Error ? error.message : 'Failed to decode transaction',
      };
    }
  }

  /**
   * Decode the message of a vault transaction, stored on chain or not yet sent.
   * Loads the lookup tables that the message uses.
   */
  public async decodeVaultTransactionMessage(message: VaultMessage): Promise<DecodedTransaction> {
    try {
      const tables = await loadLookupTables(this.connection, [message]);
      return {
        instructions: this.decodeMessageInstructions(message, tables),
        signers: message.accountKeys.slice(0, message.numSigners).map((key) => key.toBase58()),
        feePayer: message.accountKeys[0]?.toBase58(),
      };
    } catch (error) {
      console.error('Error decoding vault transaction message:', error);
      return {
        instructions: [],
        signers: [],
        error: 'Failed to decode vault transaction message',
      };
    }
  }

  private decodeMessageInstructions(
    message: VaultMessage,
    tables: Map<string, LookupTable>
  ): DecodedInstruction[] {
    const accounts = resolveMessageAccounts(message, tables);
    return message.instructions.map((instruction) =>
      this.decodeCompiledInstruction(
        accountAt(accounts, instruction.programIdIndex),
        Buffer.from(instruction.data),
        Array.from(instruction.accountIndexes, (index) => accountAt(accounts, index))
      )
    );
  }

  /**
   * Decode one instruction and add the warnings that do not depend on its program.
   * Never throws, so that one bad instruction cannot hide the others.
   */
  private decodeCompiledInstruction(
    program: MessageAccount,
    data: Buffer,
    accounts: MessageAccount[]
  ): DecodedInstruction {
    const warnings: string[] = [];
    let decoded: DecodedInstruction;

    if (program.unresolved) {
      warnings.push(`This app could not read which program this calls. ${program.unresolved}`);
      decoded = this.basicInstructionParse(program.pubkey, data, accounts);
    } else {
      try {
        decoded = this.parseInstruction(program.pubkey, data, accounts);
      } catch (error) {
        console.warn(`Failed to parse an instruction of ${program.pubkey}:`, error);
        decoded = this.basicInstructionParse(program.pubkey, data, accounts);
      }
    }

    // One warning per reason, with the numbers that the accounts table shows
    const unresolved = new Map<string, string[]>();
    accounts.forEach((account, i) => {
      if (!account.unresolved) return;
      unresolved.set(account.unresolved, [
        ...(unresolved.get(account.unresolved) ?? []),
        `#${i + 1}`,
      ]);
    });
    for (const [reason, numbers] of unresolved) {
      warnings.push(
        `This app could not read the address of account ${numbers.join(', ')}. ${reason}`
      );
    }

    warnings.push(...(decoded.warnings ?? []));
    // The parsers of the native programs give an unknown instruction such a name
    const isUnknown = /^unknown/i.test(decoded.instructionName);
    if (!decoded.warnings?.length && isUnknown) warnings.push(NOT_DECODED);

    return {
      ...decoded,
      accounts: decoded.accounts.map((account, i) =>
        accounts[i]?.unresolved ? { ...account, isUnresolved: true } : account
      ),
      rawData: data.toString('hex'),
      warnings: warnings.length > 0 ? [...new Set(warnings)] : undefined,
      isPartlyUnread:
        decoded.isPartlyUnread || !!program.unresolved || unresolved.size > 0 || isUnknown,
    };
  }

  /**
   * Parse an instruction
   */
  private parseInstruction(
    programId: PublicKey,
    data: Buffer,
    accountKeys: Array<{ pubkey: PublicKey; isSigner: boolean; isWritable: boolean }>
  ): DecodedInstruction {
    const programIdStr = programId.toBase58();

    // Check for known programs first
    if (this.isKnownProgram(programIdStr)) {
      return this.parseKnownProgramInstruction(programId, data, accountKeys);
    }

    // Get the IDL entry to check format
    const idlEntry = idlManager.getIdl(programIdStr);
    let failure: string | undefined;

    // Try Kinobi parser for Kinobi-format IDLs
    if (idlEntry?.format === IdlFormat.KINOBI && idlEntry.parser) {
      try {
        const decoded = idlEntry.parser.decodeInstruction(data);
        if (decoded) {
          // Get account names from the instruction metadata
          const instruction = idlEntry.parser.getInstruction(decoded.name);
          const accountNames = instruction?.accounts?.map((acc) => acc.name) || [];

          const formattedName = this.formatInstructionName(decoded.name);
          return {
            programId: programIdStr,
            programName: this.getProgramName(programIdStr),
            instructionName: formattedName,
            instructionTitle: formatInstructionTitle(formattedName),
            accounts: accountKeys.map((key, i) => ({
              name: accountNames[i] || `Account ${i}`,
              pubkey: key.pubkey.toBase58(),
              isSigner: key.isSigner,
              isWritable: key.isWritable,
            })),
            args: decoded.data || {},
            warnings: unreadBytesWarning(decoded.unreadBytes),
            isPartlyUnread: decoded.unreadBytes > 0,
          };
        }
      } catch (error) {
        console.warn(`Kinobi parser failed for ${programIdStr}:`, error);
        failure = errorMessage(error);
      }
    }

    // Try to decode with Anchor IDL (for Anchor-compatible formats)
    if (idlEntry && isAnchorCompatible(idlEntry.format)) {
      const coder = this.instructionCoders.get(programIdStr);

      if (coder) {
        try {
          // The coder trusts every length in the data, so check them first
          const checked = checkAnchorData(idlEntry.idl, data);
          const decoded = checked && coder.decode(data);

          if (decoded) {
            // Get the IDL to map account names
            let accountNames: string[] = [];

            if (idlEntry?.idl?.instructions) {
              const instruction = idlEntry.idl.instructions.find(
                (ix: any) => ix.name === decoded.name
              );
              if (instruction?.accounts) {
                accountNames = instruction.accounts.map((acc: any) => acc.name || `Account`);
              }
            }

            const formattedName = this.formatInstructionName(decoded.name || 'UnknownInstruction');
            return {
              programId: programIdStr,
              programName: this.getProgramName(programIdStr),
              instructionName: formattedName,
              instructionTitle: formatInstructionTitle(formattedName),
              accounts: accountKeys.map((key, i) => ({
                name: accountNames[i] || `Account ${i}`,
                pubkey: key.pubkey.toBase58(),
                isSigner: key.isSigner,
                isWritable: key.isWritable,
              })),
              args: decoded.data || {},
              warnings: unreadBytesWarning(checked.unreadBytes),
              isPartlyUnread: checked.unreadBytes > 0,
            };
          }
        } catch (error) {
          console.warn(`BorshInstructionCoder failed for ${programIdStr}:`, error);
          failure = errorMessage(error);
        }
      }
    }

    // Fallback to basic parsing
    return this.basicInstructionParse(programId, data, accountKeys, failure);
  }

  /**
   * Check if program is a known program
   */
  private isKnownProgram(programIdStr: string): boolean {
    const knownPrograms = [
      '11111111111111111111111111111111', // System
      'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', // Token
      'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', // Token-2022
      'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', // Memo
      'Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo', // Memo Legacy
      'ComputeBudget111111111111111111111111111111', // Compute Budget
      'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL', // Associated Token
      'AddressLookupTab1e1111111111111111111111111', // Address Lookup Table
      'Vote111111111111111111111111111111111111111', // Vote
      'Stake11111111111111111111111111111111111111', // Stake
      'Config1111111111111111111111111111111111111', // Config
      'BPFLoaderUpgradeab1e11111111111111111111111', // BPF Upgradeable Loader
    ];
    return knownPrograms.includes(programIdStr);
  }

  /**
   * Parse known program instructions
   */
  private parseKnownProgramInstruction(
    programId: PublicKey,
    data: Buffer,
    accountKeys: Array<{ pubkey: PublicKey; isSigner: boolean; isWritable: boolean }>
  ): DecodedInstruction {
    const programIdStr = programId.toBase58();

    // Check if we have a Kinobi parser for this known program
    const idlEntry = idlManager.getIdl(programIdStr);
    let failure: string | undefined;
    if (idlEntry?.format === IdlFormat.KINOBI && idlEntry.parser) {
      try {
        const decoded = idlEntry.parser.decodeInstruction(data);
        if (decoded) {
          const instruction = idlEntry.parser.getInstruction(decoded.name);
          const accountNames = instruction?.accounts?.map((acc) => acc.name) || [];

          // Determine instruction type and create typed data for token transfers
          let instructionData: InstructionData | undefined;

          if (
            programIdStr === 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' ||
            programIdStr === 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
          ) {
            const name = decoded.name.toLowerCase();
            if (name === 'transfer') {
              instructionData = {
                fromTokenAccount: accountKeys[0]?.pubkey?.toBase58() || 'Unknown',
                toTokenAccount: accountKeys[1]?.pubkey?.toBase58() || 'Unknown',
                authority: accountKeys[2]?.pubkey?.toBase58() || 'Unknown',
                amount: BigInt(decoded.data.amount || 0),
                decimals: 0, // Basic transfer doesn't have decimals
              };
            } else if (name === 'transferchecked') {
              instructionData = {
                mint: accountKeys[1]?.pubkey?.toBase58() || 'Unknown',
                fromTokenAccount: accountKeys[0]?.pubkey?.toBase58() || 'Unknown',
                toTokenAccount: accountKeys[2]?.pubkey?.toBase58() || 'Unknown',
                authority: accountKeys[3]?.pubkey?.toBase58() || 'Unknown',
                amount: BigInt(decoded.data.amount || 0),
                decimals: decoded.data.decimals || 0,
              };
            }
          }

          const formattedName = this.formatInstructionName(decoded.name);
          return {
            programId: programIdStr,
            programName: this.getProgramName(programIdStr),
            instructionName: formattedName,
            instructionTitle: formatInstructionTitle(formattedName),
            data: instructionData,
            accounts: accountKeys.map((key, i) => ({
              name: accountNames[i] || this.getTokenAccountName(data[0], i),
              pubkey: key.pubkey.toBase58(),
              isSigner: key.isSigner,
              isWritable: key.isWritable,
            })),
            args: decoded.data || {},
            warnings: unreadBytesWarning(decoded.unreadBytes),
            isPartlyUnread: decoded.unreadBytes > 0,
          };
        }
      } catch (error) {
        console.warn(
          `Kinobi parser failed for known program ${programIdStr}, falling back to hardcoded parsing:`,
          error
        );
        failure = errorMessage(error);
      }
    }

    // System Program
    if (programIdStr === '11111111111111111111111111111111') {
      return this.parseSystemInstruction(data, accountKeys);
    }

    // Token Programs (fallback to hardcoded parsing if no Kinobi parser)
    if (
      programIdStr === 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' ||
      programIdStr === 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
    ) {
      const decoded = this.parseTokenInstruction(programIdStr, data, accountKeys);
      // The IDL lacks the newer Token-2022 values, which the parser above may know
      const isKnownValue =
        failure?.includes('unknown value') &&
        !Object.values(decoded.args).some((value) => /^unknown/i.test(String(value)));
      if (!failure || isKnownValue || decoded.warnings?.length) return decoded;
      return {
        ...decoded,
        warnings: [
          ...(decoded.warnings ?? []),
          `This app could not read all of the arguments (${failure}), so the values below can be wrong. Check the raw data.`,
        ],
        isPartlyUnread: true,
      };
    }

    // Memo Programs
    if (
      programIdStr === 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr' ||
      programIdStr === 'Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo'
    ) {
      return this.parseMemoInstruction(programIdStr, data, accountKeys);
    }

    // Compute Budget Program
    if (programIdStr === 'ComputeBudget111111111111111111111111111111') {
      return this.parseComputeBudgetInstruction(data, accountKeys);
    }

    // Associated Token Program
    if (programIdStr === 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL') {
      return this.parseAssociatedTokenInstruction(data, accountKeys);
    }

    // Address Lookup Table Program
    if (programIdStr === 'AddressLookupTab1e1111111111111111111111111') {
      return this.parseAddressLookupTableInstruction(data, accountKeys);
    }

    // Stake Program
    if (programIdStr === 'Stake11111111111111111111111111111111111111') {
      return this.parseStakeInstruction(data, accountKeys);
    }

    // Vote Program
    if (programIdStr === 'Vote111111111111111111111111111111111111111') {
      return this.parseVoteInstruction(data, accountKeys);
    }

    // BPF Upgradeable Loader
    if (programIdStr === 'BPFLoaderUpgradeab1e11111111111111111111111') {
      return this.parseBpfLoaderUpgradeableInstruction(data, accountKeys);
    }

    // Fallback
    return this.basicInstructionParse(programId, data, accountKeys);
  }

  /**
   * Parse Vote program instructions
   */
  private parseVoteInstruction(
    data: Buffer,
    accountKeys: Array<{ pubkey: PublicKey; isSigner: boolean; isWritable: boolean }>
  ): DecodedInstruction {
    return decodeNative(VOTE_PROGRAM, data, accountKeys);
  }

  /**
   * Parse Stake program instructions
   */
  private parseStakeInstruction(
    data: Buffer,
    accountKeys: Array<{ pubkey: PublicKey; isSigner: boolean; isWritable: boolean }>
  ): DecodedInstruction {
    return decodeNative(STAKE_PROGRAM, data, accountKeys);
  }

  /**
   * Parse BPF Upgradeable Loader instructions
   */
  private parseBpfLoaderUpgradeableInstruction(
    data: Buffer,
    accountKeys: Array<{ pubkey: PublicKey; isSigner: boolean; isWritable: boolean }>
  ): DecodedInstruction {
    return decodeNative(LOADER_PROGRAM, data, accountKeys);
  }

  /**
   * Basic instruction parsing fallback. `failure` says why the data did not decode,
   * for a program that this app has an IDL for.
   */
  private basicInstructionParse(
    programId: PublicKey,
    data: Buffer,
    accountKeys: Array<{ pubkey: PublicKey; isSigner: boolean; isWritable: boolean }>,
    failure?: string
  ): DecodedInstruction {
    const programIdStr = programId.toBase58();

    // Generic fallback
    return {
      programId: programIdStr,
      programName: this.getProgramName(programIdStr),
      instructionName: 'UnknownInstruction',
      instructionTitle: 'Unknown Instruction',
      accounts: accountKeys.map((key, i) => ({
        name: `Account ${i}`,
        pubkey: key.pubkey ? key.pubkey.toBase58() : 'Unknown',
        isSigner: key.isSigner || false,
        isWritable: key.isWritable || false,
      })),
      args: {},
      rawData: data.toString('hex'),
      warnings: [
        NOT_DECODED,
        ...(failure
          ? [`The data does not match the format that this app knows (${failure}).`]
          : []),
      ],
      isPartlyUnread: true,
    };
  }

  /**
   * Parse system program instructions
   */
  private parseSystemInstruction(
    data: Buffer,
    accountKeys: Array<{ pubkey: PublicKey; isSigner: boolean; isWritable: boolean }>
  ): DecodedInstruction {
    return decodeNative(SYSTEM_PROGRAM, data, accountKeys);
  }

  /**
   * Parse token program instructions
   */
  private parseTokenInstruction(
    programId: string,
    data: Buffer,
    accountKeys: Array<{ pubkey: PublicKey; isSigner: boolean; isWritable: boolean }>
  ): DecodedInstruction {
    const program = programId === TOKEN_2022_PROGRAM.programId ? TOKEN_2022_PROGRAM : TOKEN_PROGRAM;
    return decodeNative(program, data, accountKeys);
  }

  /**
   * Decode a config transaction
   */
  private decodeConfigTransaction(
    configTx: any,
    transactionIndex: bigint,
    programId: PublicKey
  ): DecodedTransaction {
    const actions = configTx.actions || [];
    const nativeSymbol = getNativeSymbol(this.connection.rpcEndpoint);
    const decodedActions = actions.map((action: any) => decodeConfigAction(action, nativeSymbol));

    return {
      instructions: [
        {
          programId: programId.toBase58(),
          programName: 'Squads Multisig V4',
          instructionName: 'ConfigTransaction',
          instructionTitle: 'Config Transaction',
          accounts: [],
          args: {
            transactionIndex: transactionIndex.toString(),
            creator: configTx.creator?.toBase58?.() || 'Unknown',
            actions: decodedActions,
          },
          isPartlyUnread: decodedActions.some(isUnreadAction),
        },
      ],
      signers: [configTx.creator?.toBase58?.() || 'Unknown'],
    };
  }

  /**
   * Decode a batch: an overview, then the instructions of each of its transactions
   */
  private async decodeBatchTransaction(
    batch: multisig.generated.Batch,
    multisigPda: PublicKey,
    transactionIndex: bigint,
    programId: PublicKey
  ): Promise<DecodedTransaction> {
    const { size, executedTransactionIndex } = batch;
    const transactions = await loadBatchTransactions(
      this.connection,
      { multisigPda, index: transactionIndex, size },
      programId
    );
    const tables = await loadLookupTables(
      this.connection,
      transactions.flatMap((t) => ('message' in t ? [t.message] : []))
    );

    const warnings: string[] = [];
    if (size > MAX_BATCH_TRANSACTIONS) {
      warnings.push(
        `This batch has ${size} transactions. Only the first ${MAX_BATCH_TRANSACTIONS} are shown here. Approving it approves the others too.`
      );
    }
    const failed = transactions.flatMap((t) => ('error' in t ? [t.number] : []));
    if (failed.length > 0) {
      warnings.push(
        `This app could not show ${failed.length} of the ${size} transactions in this batch: number ${failed.join(', ')}. Approving the batch approves them too.`
      );
    }

    const instructions = transactions.flatMap((transaction): DecodedInstruction[] => {
      const { number } = transaction;
      const batchTransaction = { number, size, isExecuted: number <= executedTransactionIndex };
      let decoded: DecodedInstruction[] = [];
      let title = 'Could not load this transaction';
      let problem: string;
      let isUnread = true;
      if ('error' in transaction) {
        problem = transaction.error;
      } else {
        try {
          decoded = this.decodeMessageInstructions(transaction.message, tables);
          title = 'Empty transaction';
          problem = `Transaction ${number} has no instructions.`;
          isUnread = false;
        } catch (error) {
          console.error(`Failed to decode transaction ${number} of the batch:`, error);
          problem = `Transaction ${number} could not be decoded.`;
        }
      }
      // Keep an entry for a transaction with nothing to show, so that no number is missing
      if (decoded.length === 0) {
        decoded = [
          {
            programId: 'Unknown',
            programName: 'Unknown Program',
            instructionName: 'UnknownInstruction',
            instructionTitle: title,
            accounts: [],
            args: {},
            warnings: [problem],
            isPartlyUnread: isUnread,
          },
        ];
      }
      return decoded.map((instruction) => ({ ...instruction, batchTransaction }));
    });

    return {
      instructions: [
        {
          programId: programId.toBase58(),
          programName: 'Squads Multisig V4',
          instructionName: 'BatchTransaction',
          instructionTitle: 'Batch Transaction',
          accounts: [],
          args: {
            transactionIndex: transactionIndex.toString(),
            creator: batch.creator.toBase58(),
            vaultIndex: batch.vaultIndex,
            size,
            executedTransactionIndex,
            summary: `Batch contains ${size} transactions, ${executedTransactionIndex} executed`,
          },
          // The transactions that failed to load have their own entries below
          ...(warnings.length > 0 ? { warnings } : {}),
          isPartlyUnread: size > MAX_BATCH_TRANSACTIONS,
        },
        ...instructions,
      ],
      signers: [batch.creator.toBase58()],
    };
  }

  /**
   * Get program name from ID
   */
  private getProgramName(programId: string): string {
    const knownPrograms: Record<string, string> = {
      '11111111111111111111111111111111': 'System Program',
      TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA: 'Token Program',
      TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb: 'Token-2022 Program',
      ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL: 'Associated Token Program',
      ComputeBudget111111111111111111111111111111: 'Compute Budget Program',
      MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr: 'Memo Program',
      Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo: 'Memo Program (Legacy)',
      AddressLookupTab1e1111111111111111111111111: 'Address Lookup Table Program',
      Vote111111111111111111111111111111111111111: 'Vote Program',
      Stake11111111111111111111111111111111111111: 'Stake Program',
      Config1111111111111111111111111111111111111: 'Config Program',
      BPFLoaderUpgradeab1e11111111111111111111111: 'BPF Upgradeable Loader',
      BPFLoader2111111111111111111111111111111111: 'BPF Loader',
      BPFLoader1111111111111111111111111111111111: 'BPF Loader (Deprecated)',
      Ed25519SigVerify111111111111111111111111111: 'Ed25519 Program',
      KeccakSecp256k11111111111111111111111111111: 'Secp256k1 Program',
      JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4: 'Jupiter Aggregator',
      whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: 'Orca Whirlpool',
      '9W959DqEETiGZocYWCQPaJ6sBmUzgfxXfqGeTEdp3aQP': 'Orca V2',
      MERLuDFBMmsHnsBPZw2sDQZHvXFMwp8EdjudcU2HKky: 'Mercurial',
      SSwpkEEcbUqx4vtoEByFjSkhKdCT862DNVb52nZg1UZ: 'Saber',
      EewxydAPCCVuNEyrVN68PuSYdQ7wKn27V9Gjeoi8dy3S: 'Lifinity',
      CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: 'Raydium CLMM',
      '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8': 'Raydium AMM',
      [multisig.PROGRAM_ID.toBase58()]: 'Squads Multisig V4',
    };

    // Check IDL manager for name
    const idlEntry = idlManager.getIdl(programId);
    if (idlEntry) {
      return idlEntry.name;
    }

    return knownPrograms[programId] || 'Unknown Program';
  }

  /**
   * Format instruction name from snake_case to Title Case
   */
  private formatInstructionName(name: string): string {
    return name
      .split('_')
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join('');
  }

  /**
   * Get account name for token instructions
   */
  private getTokenAccountName(instructionType: number, index: number): string {
    return tokenAccountName(instructionType, index);
  }

  /**
   * Parse Memo program instructions
   */
  private parseMemoInstruction(
    programId: string,
    data: Buffer,
    accountKeys: Array<{ pubkey: PublicKey; isSigner: boolean; isWritable: boolean }>
  ): DecodedInstruction {
    // Memo program just stores UTF-8 text
    let memoText = '';
    try {
      memoText = data.toString('utf8');
    } catch {
      memoText = data.toString('hex');
    }

    return {
      programId,
      programName: 'Memo Program',
      instructionName: 'Memo',
      instructionTitle: 'Memo',
      accounts: accountKeys.map((key, i) => ({
        name: `Signer ${i + 1}`,
        pubkey: key.pubkey ? key.pubkey.toBase58() : 'Unknown',
        isSigner: key.isSigner || false,
        isWritable: key.isWritable || false,
      })),
      args: {
        memo: memoText,
        hexData: data.toString('hex'),
      },
    };
  }

  /**
   * Parse Compute Budget program instructions
   */
  private parseComputeBudgetInstruction(
    data: Buffer,
    accountKeys: Array<{ pubkey: PublicKey; isSigner: boolean; isWritable: boolean }>
  ): DecodedInstruction {
    return decodeNative(COMPUTE_BUDGET_PROGRAM, data, accountKeys);
  }

  /**
   * Parse Associated Token program instructions
   */
  private parseAssociatedTokenInstruction(
    data: Buffer,
    accountKeys: Array<{ pubkey: PublicKey; isSigner: boolean; isWritable: boolean }>
  ): DecodedInstruction {
    let instructionName: string;
    let accountNames = [
      'Funding Account',
      'Associated Token Account',
      'Wallet',
      'Token Mint',
      'System Program',
      'Token Program',
    ];

    // No data means Create, as in the first version of the program
    switch (data.length === 0 ? 0 : data[0]) {
      case 0:
        instructionName = 'Create Associated Token Account';
        break;
      case 1:
        instructionName = 'Create Idempotent';
        break;
      case 2:
        instructionName = 'Recover Nested';
        accountNames = [
          'Nested Token Account',
          'Nested Token Mint',
          'Destination Token Account',
          'Owner Token Account',
          'Owner Token Mint',
          'Wallet',
          'Token Program',
        ];
        break;
      default:
        instructionName = 'Unknown Associated Token Instruction';
        accountNames = [];
    }

    return {
      programId: 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL',
      programName: 'Associated Token Program',
      instructionName,
      accounts: accountKeys.map((key, i) => ({
        name: accountNames[i] || `Account ${i}`,
        pubkey: key.pubkey ? key.pubkey.toBase58() : 'Unknown',
        isSigner: key.isSigner || false,
        isWritable: key.isWritable || false,
      })),
      args: {},
    };
  }

  /**
   * Parse Address Lookup Table program instructions
   */
  private parseAddressLookupTableInstruction(
    data: Buffer,
    accountKeys: Array<{ pubkey: PublicKey; isSigner: boolean; isWritable: boolean }>
  ): DecodedInstruction {
    const instructionType = data.readUInt32LE(0);
    let instructionName = 'Unknown Lookup Table Instruction';
    let args: any = {};

    switch (instructionType) {
      case 0: // CreateLookupTable
        instructionName = 'Create Lookup Table';
        if (data.length >= 13) {
          args = {
            recentSlot: data.readBigUInt64LE(4).toString(),
            bumpSeed: data[12],
          };
        }
        break;
      case 1: // FreezeLookupTable
        instructionName = 'Freeze Lookup Table';
        break;
      case 2: // ExtendLookupTable
        instructionName = 'Extend Lookup Table';
        // A u64 count comes before the addresses
        args = {
          addresses: Array.from(
            { length: Math.floor(Math.max(data.length - 12, 0) / 32) },
            (_, i) => new PublicKey(data.subarray(12 + i * 32, 44 + i * 32)).toBase58()
          ),
        };
        break;
      case 3: // DeactivateLookupTable
        instructionName = 'Deactivate Lookup Table';
        break;
      case 4: // CloseLookupTable
        instructionName = 'Close Lookup Table';
        break;
    }

    return {
      programId: 'AddressLookupTab1e1111111111111111111111111',
      programName: 'Address Lookup Table Program',
      instructionName,
      accounts: accountKeys.map((key, i) => ({
        name: this.getAddressLookupTableAccountName(instructionType, i),
        pubkey: key.pubkey ? key.pubkey.toBase58() : 'Unknown',
        isSigner: key.isSigner || false,
        isWritable: key.isWritable || false,
      })),
      args,
    };
  }

  /**
   * Get account name for address lookup table instructions
   */
  private getAddressLookupTableAccountName(instructionType: number, index: number): string {
    switch (instructionType) {
      case 0: // CreateLookupTable
        return (
          ['Lookup Table', 'Authority', 'Payer', 'System Program'][index] || `Account ${index}`
        );
      case 1: // FreezeLookupTable
        return ['Lookup Table', 'Authority'][index] || `Account ${index}`;
      case 2: // ExtendLookupTable
        return (
          ['Lookup Table', 'Authority', 'Payer', 'System Program'][index] || `Account ${index}`
        );
      case 3: // DeactivateLookupTable
        return ['Lookup Table', 'Authority'][index] || `Account ${index}`;
      case 4: // CloseLookupTable
        return ['Lookup Table', 'Authority', 'Recipient'][index] || `Account ${index}`;
      default:
        return `Account ${index}`;
    }
  }
}
