"use client";

import { use } from "react";

import type { RowEdit } from "@kikstart/filter-grid/edit";

import { useFormat } from "../../ui/messages.tsx";
import type { PanelEditActionsProps } from "../../ui/row-panel-edit.ts";
import { useStoreValue } from "../../ui/use-store-value.ts";
import { PanelEditStateContext } from "../panel-edit-state.ts";

interface NoteProps {
  session: RowEdit;
  openKey: string | null;
}

function FailureNote({ session, openKey }: NoteProps) {
  const status = useStoreValue(session.status.subscribe, session.status.get);
  if (status.failure === null || status.key !== openKey) {
    return null;
  }
  return (
    <p className="qg-row-panel-note" role="alert" data-row-panel-failure="">
      <bdi>{status.failure}</bdi>
    </p>
  );
}

// The notice stays while the panel shows the row the navigation went to, so it describes that move.
function DiscardNote({ session, openKey }: NoteProps) {
  const format = useFormat();
  const status = useStoreValue(session.status.subscribe, session.status.get);
  const { discarded } = status;
  if (discarded === null || discarded.key !== openKey) {
    return null;
  }
  return (
    <p className="qg-row-panel-note" role="status" data-row-panel-discarded="">
      <bdi>{format("edit-discarded", { count: discarded.changes })}</bdi>
    </p>
  );
}

export function PanelNotes({ open }: PanelEditActionsProps) {
  const session = use(PanelEditStateContext)?.session ?? null;
  if (session === null) {
    return null;
  }
  return (
    <>
      <FailureNote session={session} openKey={open.key} />
      <DiscardNote session={session} openKey={open.key} />
    </>
  );
}
