/** What setting a validator's repeat-removal penalty does compared with its current score. */
export interface ScoreChange {
  kind: 'raised' | 'lowered' | 'same' | 'unknown';
  text: string;
}

/** `current` is null or undefined when the validator record is missing or unreadable. */
export function describeScoreChange(
  current: number | null | undefined,
  next: number | null,
  loading: boolean
): ScoreChange {
  if (next === null) {
    return { kind: 'unknown', text: 'Changes the penalty to a value that could not be decoded' };
  }
  const points = `${next} point${next === 1 ? '' : 's'}`;
  if (loading) {
    return { kind: 'unknown', text: `Sets the penalty to ${points}. Checking the current score…` };
  }
  if (current === null || current === undefined) {
    return {
      kind: 'unknown',
      text: `Sets the penalty to ${points}. The current score is not known, so this may raise or lower it`,
    };
  }
  if (next === current) return { kind: 'same', text: `Sets the penalty to ${points}` };
  if (next > current) {
    return {
      kind: 'raised',
      text: 'Penalizes this validator for being removed again for poor performance',
    };
  }
  return {
    kind: 'lowered',
    text:
      next === 0
        ? "Clears this validator's repeat-removal penalty"
        : "Works off part of this validator's repeat-removal penalty",
  };
}
