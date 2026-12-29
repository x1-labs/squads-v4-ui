import { ReactNode } from 'react';

/** Replaces a page that cannot be shown, and says why. */
export function ProblemPanel({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div role="alert" className="space-y-3 text-sm text-muted-foreground">
      <h1 className="text-2xl font-bold text-foreground">{title}</h1>
      {children}
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/** A full address, for the reader to compare. */
export function FullAddress({ children }: { children: string | undefined }) {
  return <span className="break-all font-mono text-foreground">{children}</span>;
}
