import { isFinalProposalStatus } from '../preflight';

/**
 * Text for an instruction whose values match the chain right now. An approved
 * transaction stays executable, even when stale, so a match today does not mean
 * that a later run changes nothing. Null once the proposal can no longer run.
 */
export function matchesCurrentState(
  effect: string,
  status: string | undefined,
  scope = 'whatever the state is then'
): string | null {
  if (isFinalProposalStatus(status)) return null;
  return `Matches the current state. If it is executed later, it will ${effect}, ${scope}`;
}

/** Tone for a card that needs `value` from the chain: only a real value keeps a calm tone. */
export function cautiousTone<T extends string>(
  tone: T,
  value: unknown,
  loading: boolean
): T | 'amber' {
  if (tone === 'red') return tone;
  return loading || value === null || value === undefined ? 'amber' : tone;
}

/**
 * A handover to the key that signs it. The programs require the signer to hold
 * the role already, so this one can never change the holder.
 */
export function isSelfHandover(signer: string | undefined, next: string | undefined): boolean {
  return signer !== undefined && signer === next;
}
