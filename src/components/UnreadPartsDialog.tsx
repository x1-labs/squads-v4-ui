import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';

type UnreadPartsDialogProps = {
  /** One line for each part, from `unreadParts`. */
  parts: string[];
  onClose: () => void;
  onApprove: () => void;
};

/** Asks before a member approves a proposal that this app could not read completely. */
export const UnreadPartsDialog = ({ parts, onClose, onApprove }: UnreadPartsDialogProps) => {
  const [accepted, setAccepted] = useState(false);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Part of this proposal could not be read</DialogTitle>
          <DialogDescription>
            This app cannot say everything that this proposal does. Your approval covers these parts
            too.
          </DialogDescription>
        </DialogHeader>
        <div
          role="alert"
          className="rounded-lg border border-destructive bg-destructive/10 p-3 text-sm"
        >
          <div className="flex items-start gap-2 text-destructive">
            <AlertTriangle className="mt-0.5 h-5 w-5 flex-shrink-0" />
            <ul className="min-w-0 space-y-1">
              {parts.map((part) => (
                <li key={part} className="break-words [overflow-wrap:anywhere]">
                  {part}
                </li>
              ))}
            </ul>
          </div>
          <label className="mt-3 flex items-start gap-2 text-foreground">
            <Checkbox
              className="mt-0.5"
              checked={accepted}
              onCheckedChange={(checked) => setAccepted(checked === true)}
            />
            <span>I checked these parts myself, outside this app, and still want to approve.</span>
          </label>
        </div>
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={!accepted} onClick={onApprove}>
            Approve anyway
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
