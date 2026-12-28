"use client";

import { useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "./ui/alert-dialog";

export interface Question {
  readonly title: string;
  readonly body: string;
  /** What the button that goes ahead says. */
  readonly confirm: string;
  readonly onConfirm: () => void;
}

interface ConfirmDialogProps {
  /** Null while there is nothing to ask. */
  readonly question: Question | null;
  readonly onClose: () => void;
}

/** Asks before something that cannot be undone. */
export function ConfirmDialog({ question, onClose }: ConfirmDialogProps) {
  // The dialog keeps its text while it fades out.
  const [shown, setShown] = useState(question);
  if (question && question !== shown) setShown(question);

  return (
    <AlertDialog
      open={question !== null}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
    >
      <AlertDialogContent>
        <div>
          <AlertDialogTitle>{shown?.title}</AlertDialogTitle>
          <AlertDialogDescription>{shown?.body}</AlertDialogDescription>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={shown?.onConfirm}>{shown?.confirm}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
