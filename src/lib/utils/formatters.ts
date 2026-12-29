import type { NativeSymbol } from '@/lib/network';

/**
 * Number of decimals in the native token. Identical on X1 and Solana — both
 * split the native unit into 1,000,000,000 lamports — so only the ticker
 * printed alongside an amount is chain-dependent.
 */
const NATIVE_DECIMALS = 9;

/**
 * Amounts always use this locale. With a browser locale that groups with a dot,
 * 1,234 and 1.234 would look the same.
 */
const AMOUNT_LOCALE = 'en-US';

/**
 * Format lamports as an exact amount of the chain's native token, with no
 * rounding. For lists and totals use `formatNativeAmountCompact`.
 *
 * The symbol is passed in rather than baked in: the same bundle serves X1
 * (XNT) and Solana (SOL). Components read it from `useNativeSymbol()`.
 */
export function formatNativeAmount(
  lamports: bigint | number | string | undefined | null,
  symbol: NativeSymbol
): string {
  if (lamports === undefined || lamports === null) {
    return `0 ${symbol}`;
  }

  return formatTokenAmount(lamports, NATIVE_DECIMALS, symbol);
}

/**
 * Format token amount with decimals
 */
export function formatTokenAmount(
  amount: bigint | number | string,
  decimals: number,
  symbol?: string
): string {
  const amountBigInt = typeof amount === 'bigint' ? amount : BigInt(amount.toString());

  if (decimals === 0) {
    const whole = amountBigInt.toLocaleString(AMOUNT_LOCALE);
    return symbol ? `${whole} ${symbol}` : whole;
  }

  const divisor = BigInt(10) ** BigInt(decimals);
  const wholePart = amountBigInt / divisor;
  const fractionalPart = amountBigInt % divisor;

  // Format fractional part with leading zeros
  const fractionalStr = fractionalPart.toString().padStart(decimals, '0');

  // Remove trailing zeros
  const trimmedFractional = fractionalStr.replace(/0+$/, '');

  if (trimmedFractional === '') {
    const result = wholePart.toLocaleString(AMOUNT_LOCALE);
    return symbol ? `${result} ${symbol}` : result;
  }

  const result = `${wholePart.toLocaleString(AMOUNT_LOCALE)}.${trimmedFractional}`;
  return symbol ? `${result} ${symbol}` : result;
}

/**
 * Shorten a public key for display
 */
export function shortenAddress(address: string, chars = 4): string {
  if (!address || address.length <= chars * 2 + 3) return address;
  return `${address.slice(0, chars)}...${address.slice(-chars)}`;
}

/**
 * Format large numbers with K, M, B suffixes
 */
export function formatLargeNumber(value: number, decimals: number = 2): string {
  if (value < 1000) {
    return value.toFixed(decimals);
  } else if (value < 1000000) {
    return `${(value / 1000).toFixed(decimals)}K`;
  } else if (value < 1000000000) {
    return `${(value / 1000000).toFixed(decimals)}M`;
  } else {
    return `${(value / 1000000000).toFixed(decimals)}B`;
  }
}

/**
 * Format the native token with abbreviated units for large amounts.
 */
export function formatNativeAmountCompact(
  lamports: bigint | number | string | undefined | null,
  symbol: NativeSymbol
): string {
  if (lamports === undefined || lamports === null) {
    return `0 ${symbol}`;
  }

  // Handle decimal numbers by rounding them first
  const lamportsBigInt =
    typeof lamports === 'bigint' ? lamports : BigInt(Math.round(Number(lamports)));

  // Convert lamports to whole native units
  const value = Number(lamportsBigInt) / 10 ** NATIVE_DECIMALS;

  if (value < 1000) {
    return `${value.toFixed(2)} ${symbol}`;
  } else if (value < 1000000) {
    return `${(value / 1000).toFixed(2)}K ${symbol}`;
  } else if (value < 1000000000) {
    return `${(value / 1000000).toFixed(2)}M ${symbol}`;
  } else {
    return `${(value / 1000000000).toFixed(2)}B ${symbol}`;
  }
}

/** A bigint, or a BN from any copy of bn.js (minified builds lose the class name). */
function toInteger(value: any): bigint | undefined {
  if (typeof value === 'bigint') return value;
  if (value && typeof value === 'object' && 'words' in value && 'negative' in value) {
    return BigInt(value.toString(10));
  }
  return undefined;
}

/**
 * Copy of `value` for `JSON.stringify`, which shows a BN as hex with no prefix,
 * throws on a bigint, and lists the bytes of a buffer one by one.
 */
function toDisplayValue(value: any): any {
  const integer = toInteger(value);
  if (integer !== undefined) return integer.toString();
  if (!value || typeof value !== 'object') return value;
  if (typeof value.toBase58 === 'function') return value.toBase58();
  if (value instanceof Uint8Array) return `0x${Buffer.from(value).toString('hex')}`;
  if (Array.isArray(value)) return value.map(toDisplayValue);
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toDisplayValue(v)]));
}

/**
 * Format instruction argument values for display
 */
export function formatInstructionValue(value: any, key?: string): string {
  if (value === null || value === undefined) return 'null';

  const integer = toInteger(value);
  if (integer !== undefined) return integer.toLocaleString(AMOUNT_LOCALE);

  // Handle hex strings that might represent numbers
  if (typeof value === 'object' && value.hex) {
    try {
      const num = BigInt('0x' + value.hex);
      return num.toLocaleString(AMOUNT_LOCALE);
    } catch {
      return value.hex;
    }
  }

  if (typeof value === 'object') {
    const display = toDisplayValue(value);
    if (typeof display === 'string') return display;

    const text = JSON.stringify(display, null, 2);
    // Show a count for longer arrays, except the actions of a config transaction
    if (Array.isArray(display) && key !== 'actions' && display.length > 3) {
      return `[${display.length} items]\n${text}`;
    }
    return text;
  }

  // Handle regular numbers
  if (typeof value === 'number') {
    return Number.isInteger(value) ? value.toLocaleString(AMOUNT_LOCALE) : String(value);
  }

  return String(value);
}
