/**
 * Checks for a stake withdrawal whose amount was fixed when it was proposed.
 * The balance can rise before the proposal executes: anyone can send lamports
 * to a stake account.
 */

export type WithdrawOutcome =
  /** The amount is the whole balance, so the account closes. */
  | 'closes'
  /** The account keeps at least the rent reserve. */
  | 'partial'
  /** The rest is more than zero but below the rent reserve, which the program rejects. */
  | 'fails'
  /** As `fails`, but only one of the known reserves rejects it. */
  | 'mayFail'
  | 'tooMuch'
  | 'missing';

/**
 * `reserves` has the rent reserve stored in the account and the one that applies
 * now. The stake program on X1 checks the current one. Older versions of the
 * program check the stored one.
 */
export function checkWithdrawAmount({
  amount,
  balance,
  reserves,
}: {
  amount: bigint;
  balance: bigint | null;
  reserves: bigint[];
}): { outcome: WithdrawOutcome; remaining: bigint } {
  if (balance === null || balance === 0n) return { outcome: 'missing', remaining: 0n };
  const remaining = balance - amount;
  if (remaining < 0n) return { outcome: 'tooMuch', remaining };
  if (remaining === 0n) return { outcome: 'closes', remaining };
  const enoughFor = reserves.filter((reserve) => remaining >= reserve).length;
  if (enoughFor === reserves.length) return { outcome: 'partial', remaining };
  return { outcome: enoughFor === 0 ? 'fails' : 'mayFail', remaining };
}

/**
 * Whether a withdrawal from an inactive account has to close it. An account that
 * keeps less than the rent reserve is not allowed.
 */
export function closesAccount(amount: bigint, balance: bigint, reserve: bigint): boolean {
  return balance - amount < reserve;
}

/**
 * An account's exact balance, or null when the account does not exist. Reads the
 * raw response, because web3.js returns a JS number that rounds above 2^53.
 * Throws when the balance could not be read.
 */
export async function fetchExactLamports(
  rpcEndpoint: string,
  address: string
): Promise<bigint | null> {
  const response = await fetch(rpcEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'getAccountInfo',
      params: [
        address,
        { encoding: 'base64', commitment: 'confirmed', dataSlice: { offset: 0, length: 0 } },
      ],
    }),
  });
  const text = await response.text();
  const lamports = text.match(/"lamports":\s*(\d+)/);
  if (lamports) return BigInt(lamports[1]);
  if (/"value":\s*null/.test(text)) return null;
  throw new Error('Could not read the account balance');
}

const DECIMALS = 9;

/** Lamports of an amount typed by the user, or null when it is not an amount. */
export function toLamports(text: string): bigint | null {
  const match = text.trim().match(/^(\d*)\.?(\d*)$/);
  if (match && (match[1] || match[2])) {
    return BigInt(match[1] + match[2].slice(0, DECIMALS).padEnd(DECIMALS, '0'));
  }
  // Number inputs also accept an exponent, such as 1e3.
  const value = /e/i.test(text) ? Number(text) : NaN;
  return Number.isFinite(value) && value >= 0 ? BigInt(Math.floor(value * 10 ** DECIMALS)) : null;
}

/** The exact amount as text for an amount input. */
export function lamportsToInput(lamports: bigint): string {
  const digits = lamports.toString().padStart(DECIMALS + 1, '0');
  const fraction = digits.slice(-DECIMALS).replace(/0+$/, '');
  return digits.slice(0, -DECIMALS) + (fraction && `.${fraction}`);
}
