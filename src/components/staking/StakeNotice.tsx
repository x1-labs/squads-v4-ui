import React from 'react';

const TONES = {
  red: 'bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-400',
  amber: 'bg-yellow-50 text-yellow-700 dark:bg-yellow-950/30 dark:text-yellow-400',
  muted: 'bg-muted text-muted-foreground',
};

/** A short note under stake details, on approval cards and in the staking dialogs. */
export const StakeNotice: React.FC<{ tone: keyof typeof TONES; children: React.ReactNode }> = ({
  tone,
  children,
}) => <div className={`break-words rounded p-2 text-xs ${TONES[tone]}`}>{children}</div>;
