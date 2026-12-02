"use client";

import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/react/alert-dialog";

import {
  countParams,
  useLocale,
  useMessages,
} from "../../components/messages.tsx";

export type PromptAnswer = "save" | "discard" | "keep";

export interface UnsavedPromptProps {
  open: boolean;
  changes: number;
  unavailableReason: string | null;
  onAnswer: (answer: PromptAnswer) => void;
}

interface UnavailableNoteProps {
  reason: string | null;
}

function UnavailableNote({ reason }: UnavailableNoteProps) {
  if (!reason) {
    return null;
  }
  return (
    <bdi className="qg-edit-note" data-edit-note="unavailable">
      {reason}
    </bdi>
  );
}

export function UnsavedPrompt({
  open,
  changes,
  unavailableReason,
  onAnswer,
}: UnsavedPromptProps) {
  const messages = useMessages();
  const locale = useLocale();
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next, details) => {
        if (next) {
          return;
        }
        const value = details.returnValue;
        onAnswer(value === "save" || value === "discard" ? value : "keep");
      }}
    >
      <AlertDialogBackdrop />
      <AlertDialogContent className="qg-edit-prompt" data-part="edit-prompt">
        <div data-slot="stack">
          <AlertDialogTitle>
            <bdi>{messages.editPromptTitle(countParams(changes, locale))}</bdi>
          </AlertDialogTitle>
          <AlertDialogDescription>
            <bdi>{messages.editPromptBody(countParams(changes, locale))}</bdi>
          </AlertDialogDescription>
          <UnavailableNote reason={unavailableReason} />
        </div>
        <div data-slot="row">
          <AlertDialogClose data-edit-prompt="keep" value="keep">
            {messages.editKeepEditing}
          </AlertDialogClose>
          <AlertDialogClose data-edit-prompt="discard" value="discard">
            {messages.editDiscard}
          </AlertDialogClose>
          <AlertDialogClose
            data-variant="solid"
            data-edit-prompt="save"
            value="save"
            disabled={unavailableReason !== null}
          >
            {messages.editSave}
          </AlertDialogClose>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
