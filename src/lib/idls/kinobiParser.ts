import { PublicKey } from '@solana/web3.js';

export interface KinobiInstruction {
  name: string;
  type?: string;
  discriminator?: number[];
  accounts: Array<{
    name: string;
    isSigner?: boolean;
    isWritable?: boolean;
  }>;
  arguments: Array<{
    name: string;
    type: any;
  }>;
}

export interface KinobiDecodedInstruction {
  name: string;
  data: any;
  /** Bytes after the last argument, or 0 when they are all zero. */
  unreadBytes: number;
}

interface ParsedValue {
  value: any;
  bytesRead: number;
}

/** Bytes that each supported number format takes. */
const NUMBER_SIZES: Record<string, number> = {
  u8: 1,
  i8: 1,
  u16: 2,
  i16: 2,
  u32: 4,
  i32: 4,
  u64: 8,
  i64: 8,
  u128: 16,
  i128: 16,
};

export class KinobiIdlParser {
  private idl: any;
  private instructions: Map<string, KinobiInstruction> = new Map();
  private instructionsByDiscriminator: Map<string, KinobiInstruction> = new Map();
  private instructionsByIndex: Map<number, KinobiInstruction> = new Map();

  constructor(idl: any) {
    this.idl = idl;
    this.parseInstructions();
  }

  private parseInstructions() {
    if (!this.idl?.program?.instructions) {
      return;
    }

    this.idl.program.instructions.forEach((instruction: any, index: number) => {
      const parsed = this.parseInstruction(instruction, index);
      this.instructions.set(parsed.name, parsed);

      if (parsed.discriminator) {
        const discriminatorKey = parsed.discriminator.join(',');
        this.instructionsByDiscriminator.set(discriminatorKey, parsed);
      }

      this.instructionsByIndex.set(index, parsed);
    });
  }

  private parseInstruction(instruction: any, index: number): KinobiInstruction {
    const accounts: Array<{ name: string; isSigner?: boolean; isWritable?: boolean }> = [];
    const args: Array<{ name: string; type: any }> = [];

    // Parse accounts
    if (instruction.accounts && Array.isArray(instruction.accounts)) {
      instruction.accounts.forEach((account: any) => {
        accounts.push({
          name: account.name,
          isSigner: account.isSigner || false,
          isWritable: account.isWritable || account.isMut || false,
        });
      });
    }

    // Parse arguments
    if (instruction.arguments && Array.isArray(instruction.arguments)) {
      instruction.arguments.forEach((arg: any) => {
        args.push({
          name: arg.name,
          type: arg.type,
        });
      });
    }

    let discriminator: number[] | undefined;

    if (instruction.discriminator) {
      if (Array.isArray(instruction.discriminator)) {
        discriminator = instruction.discriminator;
      } else if (instruction.discriminator.value) {
        discriminator = instruction.discriminator.value;
      }
    } else if (instruction.discriminators && Array.isArray(instruction.discriminators)) {
      // Kinobi/Codama format with discriminators array
      const fieldDiscriminator = instruction.discriminators.find(
        (d: any) => d.kind === 'fieldDiscriminatorNode'
      );

      if (fieldDiscriminator && fieldDiscriminator.name) {
        // Find the argument with the discriminator name
        const discriminatorArg = instruction.arguments?.find(
          (arg: any) => arg.name === fieldDiscriminator.name
        );

        if (discriminatorArg?.defaultValue?.number !== undefined) {
          // For single byte discriminators (like SPL Token)
          discriminator = [discriminatorArg.defaultValue.number];
        } else if (discriminatorArg?.defaultValue?.value !== undefined) {
          // For array discriminators
          discriminator = Array.isArray(discriminatorArg.defaultValue.value)
            ? discriminatorArg.defaultValue.value
            : [discriminatorArg.defaultValue.value];
        }
      }
    }

    return {
      name: instruction.name,
      discriminator,
      accounts,
      arguments: args,
    };
  }

  /**
   * Decode an instruction from data. Throws when the data does not match the
   * argument types, or when a type is not supported: a value read from the wrong
   * position looks like a real one.
   */
  decodeInstruction(data: Buffer): KinobiDecodedInstruction | null {
    if (data.length === 0) {
      return null;
    }

    // Try single-byte discriminator first (common for SPL Token and other programs)
    // SPL Token marks discriminator as "omitted" meaning it's not part of the args to parse
    // but it IS present in the data, so we skip it and start parsing args at byte 1
    let instruction = this.instructionsByDiscriminator.get(String(data[0]));
    if (instruction) {
      return this.parseInstructionData(instruction, data, 1);
    }

    // Try 8-byte discriminator (Anchor programs)
    if (data.length >= 8) {
      const discriminatorKey = Array.from(data.subarray(0, 8)).join(',');
      instruction = this.instructionsByDiscriminator.get(discriminatorKey);
      if (instruction) {
        return this.parseInstructionData(instruction, data, 8);
      }
    }

    // Match by position only when the IDL gives the instruction no discriminator
    instruction = this.instructionsByIndex.get(data[0]);
    if (instruction && !instruction.discriminator) {
      return this.parseInstructionData(instruction, data, 1);
    }

    return null;
  }

  /**
   * Parse instruction data based on arguments
   */
  private parseInstructionData(
    instruction: KinobiInstruction,
    data: Buffer,
    start: number
  ): KinobiDecodedInstruction {
    const result: any = {};
    let offset = start;

    // Get the full instruction from IDL to check for omitted fields
    const fullInstruction = this.idl.program.instructions.find(
      (i: any) => i.name === instruction.name
    );

    for (let i = 0; i < instruction.arguments.length; i++) {
      const arg = instruction.arguments[i];

      // Check if this argument is omitted (like discriminator in SPL Token)
      const fullArg = fullInstruction?.arguments?.[i];
      if (fullArg?.defaultValueStrategy === 'omitted') {
        // Use the default value and don't consume any bytes
        if (fullArg.defaultValue?.number !== undefined) {
          result[arg.name] = fullArg.defaultValue.number;
        } else if (fullArg.defaultValue?.value !== undefined) {
          result[arg.name] = fullArg.defaultValue.value;
        }
        continue;
      }

      try {
        const { value, bytesRead } = this.parseType(arg.type, data, offset);
        result[arg.name] = value;
        offset += bytesRead;
      } catch (error) {
        throw new Error(`${arg.name}: ${error instanceof Error ? error.message : error}`);
      }
    }

    // spl-token pads an absent optional key with zeros, so only other bytes count.
    const rest = data.subarray(offset);
    return {
      name: instruction.name,
      data: result,
      unreadBytes: rest.some((byte) => byte !== 0) ? rest.length : 0,
    };
  }

  /** Throws when fewer than `size` bytes remain. */
  private requireBytes(data: Buffer, offset: number, size: number) {
    if (size > data.length - offset) {
      throw new Error('the data is too short');
    }
  }

  /**
   * Parse a type from buffer
   */
  private parseType(type: any, data: Buffer, offset: number): ParsedValue {
    switch (type?.kind) {
      case 'numberTypeNode':
        return this.parseNumber(type, data, offset);
      case 'publicKeyTypeNode':
        return this.parsePublicKey(data, offset);
      case 'stringTypeNode':
        return this.parseString(type, data, offset);
      case 'boolTypeNode':
      case 'booleanTypeNode':
        return this.parseBool(type, data, offset);
      case 'optionTypeNode':
        return this.parseOption(type, data, offset);
      case 'structTypeNode':
        return this.parseStruct(type, data, offset);
      case 'tupleTypeNode':
        return this.parseTuple(type, data, offset);
      case 'enumTypeNode':
        return this.parseEnum(type, data, offset);
      case 'definedTypeLinkNode':
        return this.parseDefinedType(type, data, offset);
      case 'arrayTypeNode':
        return this.parseArray(type, data, offset);
      case 'bytesTypeNode':
        return this.parseBytes(type, data, offset);
      default:
        throw new Error(`type ${type?.kind} is not supported`);
    }
  }

  private parseNumber(type: any, data: Buffer, offset: number): ParsedValue {
    const format = type.format || 'u32';
    const size = NUMBER_SIZES[format];
    if (size === undefined) {
      throw new Error(`number format ${format} is not supported`);
    }
    this.requireBytes(data, offset, size);

    const bytes = Buffer.from(data.subarray(offset, offset + size));
    if (type.endian === 'be') bytes.reverse();
    const unsigned = BigInt(`0x${Buffer.from(bytes).reverse().toString('hex')}`);
    const value = format.startsWith('i') ? BigInt.asIntN(size * 8, unsigned) : unsigned;
    // 64-bit and larger values do not fit a JavaScript number, so they stay text
    return { value: size >= 8 ? value.toString() : Number(value), bytesRead: size };
  }

  private parsePublicKey(data: Buffer, offset: number): ParsedValue {
    this.requireBytes(data, offset, 32);
    const pubkey = new PublicKey(data.subarray(offset, offset + 32));
    return { value: pubkey.toBase58(), bytesRead: 32 };
  }

  private parseString(type: any, data: Buffer, offset: number): ParsedValue {
    const { bytes, bytesRead } = this.readSizedBytes(type.size, data, offset);
    return { value: bytes.toString('utf8'), bytesRead };
  }

  /** One flag byte, or the number type the IDL gives. Only 0 and 1 are valid. */
  private parseFlag(prefix: any, data: Buffer, offset: number) {
    const type = prefix ?? { kind: 'numberTypeNode', format: 'u8' };
    const { value, bytesRead } = this.parseType(type, data, offset);
    const flag = Number(value);
    if (flag !== 0 && flag !== 1) {
      throw new Error(`a flag has the invalid value ${value}`);
    }
    return { isSet: flag === 1, bytesRead };
  }

  private parseBool(type: any, data: Buffer, offset: number): ParsedValue {
    const { isSet, bytesRead } = this.parseFlag(type.size, data, offset);
    return { value: isSet, bytesRead };
  }

  private parseOption(type: any, data: Buffer, offset: number): ParsedValue {
    if (type.fixed) {
      throw new Error('an option of fixed size is not supported');
    }
    const { isSet, bytesRead: prefixSize } = this.parseFlag(type.prefix, data, offset);
    if (!isSet) {
      return { value: null, bytesRead: prefixSize };
    }

    const { value, bytesRead } = this.parseType(type.item, data, offset + prefixSize);
    return { value, bytesRead: prefixSize + bytesRead };
  }

  private parseStruct(type: any, data: Buffer, offset: number): ParsedValue {
    const result: any = {};
    let currentOffset = offset;

    for (const field of type.fields ?? []) {
      const { value, bytesRead } = this.parseType(field.type, data, currentOffset);
      result[field.name] = value;
      currentOffset += bytesRead;
    }

    return { value: result, bytesRead: currentOffset - offset };
  }

  private parseTuple(type: any, data: Buffer, offset: number): ParsedValue {
    const result: any[] = [];
    let currentOffset = offset;

    for (const item of type.items ?? []) {
      const { value, bytesRead } = this.parseType(item, data, currentOffset);
      result.push(value);
      currentOffset += bytesRead;
    }

    return { value: result, bytesRead: currentOffset - offset };
  }

  private parseEnum(type: any, data: Buffer, offset: number): ParsedValue {
    const size = type.size ?? { kind: 'numberTypeNode', format: 'u8' };
    const { value: tag, bytesRead: tagSize } = this.parseType(size, data, offset);
    if (type.variants?.some((v: any) => v.discriminator !== undefined)) {
      throw new Error('an enum with its own variant numbers is not supported');
    }
    const variant = type.variants?.[Number(tag)];
    if (!variant) {
      throw new Error(`unknown value ${tag}`);
    }

    // The IDL has the names in camelCase; the program source has them capitalized
    const name = variant.name.charAt(0).toUpperCase() + variant.name.slice(1);
    if (variant.kind === 'enumEmptyVariantTypeNode') {
      return { value: name, bytesRead: tagSize };
    }
    const fields = variant.struct ?? variant.tuple;
    const { value, bytesRead } = this.parseType(fields, data, offset + tagSize);
    return { value: { [name]: value }, bytesRead: tagSize + bytesRead };
  }

  private parseDefinedType(type: any, data: Buffer, offset: number): ParsedValue {
    const definedType = this.idl.program.definedTypes?.find((t: any) => t.name === type.name);
    if (!definedType) {
      throw new Error(`type ${type.name} was not found`);
    }
    return this.parseType(definedType.type, data, offset);
  }

  private parseArray(type: any, data: Buffer, offset: number): ParsedValue {
    const result: any[] = [];
    let currentOffset = offset;

    // Determine array size
    let count: number;
    if (type.count?.kind === 'fixedCountNode') {
      count = type.count.value;
    } else if (type.count?.kind === 'prefixedCountNode') {
      const prefixResult = this.parseType(type.count.prefix, data, currentOffset);
      count = Number(prefixResult.value);
      currentOffset += prefixResult.bytesRead;
    } else {
      throw new Error(`count ${type.count?.kind} is not supported`);
    }

    // Each item takes at least one byte, so this stops a forged count before the loop
    this.requireBytes(data, currentOffset, count);
    for (let i = 0; i < count; i++) {
      const { value, bytesRead } = this.parseType(type.item, data, currentOffset);
      result.push(value);
      currentOffset += bytesRead;
    }

    return { value: result, bytesRead: currentOffset - offset };
  }

  private parseBytes(type: any, data: Buffer, offset: number): ParsedValue {
    const { bytes, bytesRead } = this.readSizedBytes(type.size, data, offset);
    return { value: bytes.toString('hex'), bytesRead };
  }

  /** Bytes with a fixed size, a length prefix, or (with no size in the IDL) all that remain. */
  private readSizedBytes(size: any, data: Buffer, offset: number) {
    let length: number;
    let prefixSize = 0;

    if (size === undefined || size === null) {
      length = data.length - offset;
    } else if (typeof size === 'number') {
      length = size;
    } else if (size.kind === 'fixedSizeNode') {
      length = size.value;
    } else if (size.kind === 'prefixedSizeNode') {
      const prefixResult = this.parseType(size.prefix, data, offset);
      length = Number(prefixResult.value);
      prefixSize = prefixResult.bytesRead;
    } else {
      throw new Error(`size ${size.kind} is not supported`);
    }

    const start = offset + prefixSize;
    this.requireBytes(data, start, length);
    return { bytes: data.subarray(start, start + length), bytesRead: prefixSize + length };
  }

  /**
   * Get instruction metadata
   */
  getInstruction(name: string): KinobiInstruction | undefined {
    return this.instructions.get(name);
  }

  /**
   * Get all instructions
   */
  getAllInstructions(): KinobiInstruction[] {
    return Array.from(this.instructions.values());
  }
}
