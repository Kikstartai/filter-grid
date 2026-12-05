"use client";

import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/react/alert-dialog";

import { useFormat } from "../../components/messages.tsx";
import type { PromptAnswer } from "@kikstart/filter-grid/edit";

import { Note } from "./edit-bar.tsx";

export interface UnsavedPromptProps {
  open: boolean;
  changes: number;
  unavailableReason: string | null;
  onAnswer: (answer: PromptAnswer) => void;
}

export function UnsavedPrompt({
  open,
  changes,
  unavailableReason,
  onAnswer,
}: UnsavedPromptProps) {
  const format = useFormat();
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
            <bdi>{format("edit-prompt-title", { count: changes })}</bdi>
          </AlertDialogTitle>
          <AlertDialogDescription>
            <bdi>{format("edit-prompt-body", { count: changes })}</bdi>
          </AlertDialogDescription>
          <Note text={unavailableReason} type="unavailable" />
        </div>
        <div data-slot="row">
          <AlertDialogClose data-edit-prompt="keep" value="keep">
            {format("edit-keep-editing")}
          </AlertDialogClose>
          <AlertDialogClose data-edit-prompt="discard" value="discard">
            {format("edit-discard")}
          </AlertDialogClose>
          <AlertDialogClose
            data-variant="solid"
            data-edit-prompt="save"
            value="save"
            disabled={unavailableReason !== null}
          >
            {format("edit-save")}
          </AlertDialogClose>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
