"use client";

import { announce } from "@ui-sdk/core";
import { usePrimitive } from "@ui-sdk/react/primitive";
import { useDeferredValue, useEffect, useLayoutEffect } from "react";

import { useStoreValue } from "../../components/use-store-value.ts";
import { useQueryGridState } from "../../react/query-grid-context.tsx";
import { EditBar } from "../components/edit-bar.tsx";
import { UnsavedPrompt } from "../components/unsaved-prompt.tsx";
import { cellEditor } from "./cell-editor.ts";
import { ConflictPopover } from "./conflict-popover.tsx";
import { resolveHeldReason } from "./edit-text.ts";
import { DraftNotes, LockedNotes, ReasonTip } from "./edit-notes.tsx";
import type { EditSession } from "./edit-session.ts";
import {
  useEditable,
  useEditLimit,
  useEditText,
} from "../use-edit-settings.ts";

interface SessionProps {
  session: EditSession;
}

// The bar is drawn a beat after the cells: a key press paints its own cell first and never waits on the count.
function SessionBar({ session }: SessionProps) {
  const summary = useDeferredValue(
    useStoreValue(session.drafts.subscribe, session.drafts.getSummary),
  );
  const status = useStoreValue(session.status.subscribe, session.status.get);
  const activeConflict = useDeferredValue(
    useStoreValue(
      session.sheet.subscribeActive,
      session.conflicts.isActiveConflict,
    ),
  );
  const held = resolveHeldReason(summary, useEditLimit(), useEditText());
  return (
    <EditBar
      bind={session.keys.attachBar}
      changes={summary.changes}
      problems={summary.problems}
      conflicts={summary.conflicts}
      activeConflict={activeConflict}
      heldReason={held}
      saving={status.saving}
      failure={status.failure}
      onSave={() => void session.saving.save()}
      onCancel={session.saving.cancel}
      onNextProblem={session.problems.goToProblem}
      onKeepMine={session.conflicts.keepActiveMine}
      onTakeTheirs={session.conflicts.takeActiveTheirs}
      onKeepAllMine={() => session.conflicts.keepMine()}
      onTakeAllTheirs={() => session.conflicts.takeTheirs()}
      onLeave={session.sheet.focusGrid}
    />
  );
}

function isPromptOpen(session: EditSession): boolean {
  return session.status.get().prompt !== null;
}

function SessionPrompt({ session }: SessionProps) {
  const open = useStoreValue(session.status.subscribe, () =>
    isPromptOpen(session),
  );
  const editLimit = useEditLimit();
  const text = useEditText();
  const summary = useStoreValue(
    session.drafts.subscribe,
    session.drafts.getSummary,
  );
  if (!open) {
    return null;
  }
  return (
    <UnsavedPrompt
      open
      changes={summary.changes}
      heldReason={
        summary.changes > 0 ? resolveHeldReason(summary, editLimit, text) : null
      }
      onAnswer={(answer) => {
        void session.leaving.answerPrompt(answer).then(() => {
          if (answer === "keep") {
            session.sheet.focusGrid();
          }
        });
      }}
    />
  );
}

// Everything Edit mode draws beside the grid, and the wiring that lasts as long as it does: the settings, the inline edit, the query guard and the ways out.
export function EditChrome({ session }: SessionProps) {
  const { query } = useQueryGridState();
  const text = useEditText();
  const editable = useEditable();
  const editLimit = useEditLimit();
  const handle = usePrimitive(cellEditor, {
    readText: session.text.readEditText,
    onCommit: session.text.commitText,
  });

  useLayoutEffect(() => {
    session.configure({ text, editable, editLimit });
  });

  useLayoutEffect(
    () =>
      session.text.attachEditor({
        edit: handle.api.edit,
        readEditing: () => handle.instance.get().editing,
        subscribe: handle.instance.subscribe,
      }),
    [session, handle],
  );

  useEffect(() => {
    query.setGuard(session.leaving.guard);
    return () => query.setGuard(null);
  }, [query, session]);

  useEffect(() => session.leaving.listen(), [session]);

  const { editEntered, editLeft } = text.messages;
  useEffect(() => {
    announce(editEntered);
    return () => announce(editLeft);
  }, [editEntered, editLeft]);

  return (
    <>
      <SessionBar session={session} />
      <SessionPrompt session={session} />
      <LockedNotes />
      <DraftNotes session={session} />
      <ReasonTip session={session} />
      <ConflictPopover session={session} />
    </>
  );
}
