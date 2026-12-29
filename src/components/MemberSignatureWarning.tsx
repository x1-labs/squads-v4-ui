import { AlertTriangle } from 'lucide-react';
import { registry } from '@/lib/registry';
import '../registry'; // Ensure registrations are loaded
import { Checkbox } from './ui/checkbox';

type MemberSignatureWarningProps = {
  /** The connected member's wallet. */
  member: string;
  /** Programs that receive its signature. */
  programs: string[];
  accepted: boolean;
  onAcceptedChange: (accepted: boolean) => void;
};

/** Shown before an execute that lends the member's own signature to other programs. */
export const MemberSignatureWarning = ({
  member,
  programs,
  accepted,
  onAcceptedChange,
}: MemberSignatureWarningProps) => (
  <div role="alert" className="rounded-lg border border-destructive bg-destructive/10 p-3 text-sm">
    <div className="flex items-start gap-2 text-destructive">
      <AlertTriangle className="mt-0.5 h-5 w-5 flex-shrink-0" />
      <div className="min-w-0 space-y-2">
        <p className="font-semibold">This proposal uses your own wallet&apos;s signature</p>
        <p>
          It can move funds from your wallet, not only from the squad&apos;s vault. Your wallet is{' '}
          <span className="break-all font-mono text-xs">{member}</span>
        </p>
        <p>{programs.length === 1 ? 'This program gets' : 'These programs get'} your signature:</p>
        <ul className="space-y-1">
          {programs.map((program) => (
            <li key={program}>
              <span className="font-medium">
                {registry.getProgramName(program) ?? 'Unknown program'}
              </span>
              <span className="block break-all font-mono text-xs">{program}</span>
            </li>
          ))}
        </ul>
        <p>
          Some proposals need this, for example to pay for a new token account. Continue only if you
          know why this one does.
        </p>
      </div>
    </div>
    <label className="mt-3 flex items-start gap-2 text-foreground">
      <Checkbox
        className="mt-0.5"
        checked={accepted}
        onCheckedChange={(checked) => onAcceptedChange(checked === true)}
      />
      <span>I understand that this can move funds from my own wallet.</span>
    </label>
  </div>
);
