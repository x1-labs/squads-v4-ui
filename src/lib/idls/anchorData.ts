/** Bytes that each type with a fixed size takes. */
const FIXED_SIZES: Record<string, number> = {
  bool: 1,
  u8: 1,
  i8: 1,
  u16: 2,
  i16: 2,
  u32: 4,
  i32: 4,
  f32: 4,
  u64: 8,
  i64: 8,
  f64: 8,
  u128: 16,
  i128: 16,
  u256: 32,
  i256: 32,
  pubkey: 32,
};

/** Walks over the data and keeps the position. Every read must fit in the data. */
class Cursor {
  offset: number;
  private data: Buffer;

  constructor(data: Buffer, offset: number) {
    this.data = data;
    this.offset = offset;
  }

  requireBytes(size: number) {
    if (size > this.data.length - this.offset) {
      throw new Error('the data is too short');
    }
  }

  skip(size: number) {
    this.requireBytes(size);
    this.offset += size;
  }

  readU8(): number {
    this.skip(1);
    return this.data[this.offset - 1];
  }

  readU32(): number {
    this.skip(4);
    return this.data.readUInt32LE(this.offset - 4);
  }
}

/** Fields are named (`{ name, type }`) in most structs, and bare types in tuples. */
function skipFields(fields: any[] | undefined, types: any[], cursor: Cursor) {
  for (const field of fields ?? []) {
    skipType(typeof field === 'object' && 'type' in field ? field.type : field, types, cursor);
  }
}

function skipType(type: any, types: any[], cursor: Cursor): void {
  if (typeof type === 'string') {
    if (type === 'string' || type === 'bytes') return cursor.skip(cursor.readU32());
    const size = FIXED_SIZES[type];
    if (size === undefined) throw new Error(`type ${type} is not supported`);
    return cursor.skip(size);
  }

  if (type?.option !== undefined) {
    const flag = cursor.readU8();
    if (flag > 1) throw new Error(`a flag has the invalid value ${flag}`);
    if (flag === 1) skipType(type.option, types, cursor);
    return;
  }

  if (type?.vec !== undefined) {
    const count = cursor.readU32();
    // Each item takes at least one byte, so this stops a forged count before the loop
    cursor.requireBytes(count);
    for (let i = 0; i < count; i++) skipType(type.vec, types, cursor);
    return;
  }

  if (type?.array !== undefined && typeof type.array[1] === 'number') {
    for (let i = 0; i < type.array[1]; i++) skipType(type.array[0], types, cursor);
    return;
  }

  const definedName = type?.defined?.name;
  const definition = definedName && types.find((t) => t.name === definedName);
  if (!definition || definition.generics?.length) {
    throw new Error(`type ${JSON.stringify(type)} is not supported`);
  }
  if (definition.type.kind === 'struct') {
    return skipFields(definition.type.fields, types, cursor);
  }
  if (definition.type.kind === 'enum') {
    const tag = cursor.readU8();
    const variant = definition.type.variants[tag];
    if (!variant) throw new Error(`${definedName}: unknown value ${tag}`);
    return skipFields(variant.fields, types, cursor);
  }
  throw new Error(`type ${definedName} is not supported`);
}

/**
 * Checks that instruction data fits the argument types of an Anchor IDL, for use
 * before Anchor's coder reads it. The coder loops up to any vector count in the
 * data, so a forged one freezes the page, and it reads a public key past the end
 * of the data as the System Program.
 *
 * Null when no instruction matches the discriminator. Throws when the data does
 * not fit. `unreadBytes` counts the bytes after the last argument.
 */
export function checkAnchorData(
  idl: any,
  data: Buffer
): { name: string; unreadBytes: number } | null {
  const instruction = idl.instructions.find((ix: any) =>
    ix.discriminator?.every((byte: number, i: number) => data[i] === byte)
  );
  if (!instruction) return null;

  const cursor = new Cursor(data, instruction.discriminator.length);
  for (const arg of instruction.args) {
    try {
      skipType(arg.type, idl.types ?? [], cursor);
    } catch (error) {
      throw new Error(`${arg.name}: ${error instanceof Error ? error.message : error}`);
    }
  }
  return { name: instruction.name, unreadBytes: data.length - cursor.offset };
}
