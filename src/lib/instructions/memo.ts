export interface MemoReading {
  /** The memo exactly as it is on chain. */
  text: string;
  /** False when the bytes are not UTF-8, so `text` can't show them faithfully. */
  isValidText: boolean;
  /** What the memo says if it is read as hex, when that gives readable text. */
  hexReading: string | null;
}

export function readMemo(text: string, hexData: string | undefined): MemoReading {
  const isValidText =
    hexData === undefined || Buffer.from(text, 'utf8').toString('hex') === hexData;

  let hexReading: string | null = null;
  if (/^([0-9a-fA-F]{2})+$/.test(text)) {
    const decoded = Buffer.from(text, 'hex').toString('utf8');
    // No control characters, and no replacement character from invalid UTF-8.
    if (!/[\p{C}\uFFFD]/u.test(decoded)) hexReading = decoded;
  }
  return { text, isValidText, hexReading };
}
