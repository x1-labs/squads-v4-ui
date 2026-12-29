import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button, type ButtonProps } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';

type Question<T> = {
  title: string;
  text: string;
  /** Shown from left to right. The first one gets the focus, so put the safe one there. */
  choices: { label: string; value: T; variant?: ButtonProps['variant'] }[];
  /** The answer when the dialog is closed without a choice. */
  closed: T;
};

type OpenQuestion = Question<unknown> & { id: number; resolve: (answer: unknown) => void };

/** Set while `QuestionDialog` is on the page. */
let openQuestion: ((question: OpenQuestion) => void) | null = null;
let lastId = 0;

/** Asks the user a question in the middle of a transaction and waits for the answer. */
export function askQuestion<T>(question: Question<T>): Promise<T> {
  return new Promise((resolve) => {
    if (!openQuestion) return resolve(question.closed);
    openQuestion({ ...question, id: ++lastId, resolve: (answer) => resolve(answer as T) });
  });
}

/**
 * Shows the questions of `askQuestion`, one at a time. It is a dialog, not a
 * toast: an open dialog keeps the keyboard focus inside, so a toast above it
 * can't be reached without a mouse. The app renders it once.
 */
export const QuestionDialog = () => {
  const [waiting, setWaiting] = useState<OpenQuestion[]>([]);
  // The last question stays rendered while the dialog fades out.
  const [shown, setShown] = useState<OpenQuestion | null>(null);
  const current = waiting[0];
  if (current && current !== shown) setShown(current);

  useEffect(() => {
    openQuestion = (question) => setWaiting((questions) => [...questions, question]);
    return () => {
      openQuestion = null;
    };
  }, []);

  if (!shown) return null;

  const answer = (value: unknown) => {
    shown.resolve(value);
    setWaiting((questions) => questions.filter((question) => question !== shown));
  };

  return (
    // The key gives the next question a new dialog, so the focus starts at its first choice.
    <Dialog
      key={shown.id}
      open={current !== undefined}
      onOpenChange={(open) => !open && answer(shown.closed)}
    >
      <DialogContent
        className="sm:max-w-[425px]"
        // A click beside the dialog is not an answer.
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-500" />
            {shown.title}
          </DialogTitle>
          <DialogDescription>{shown.text}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap justify-end gap-2">
          {shown.choices.map((choice) => (
            <Button
              key={choice.label}
              variant={choice.variant}
              onClick={() => answer(choice.value)}
            >
              {choice.label}
            </Button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
};
