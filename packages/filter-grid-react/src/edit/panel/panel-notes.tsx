"use client";

import type { RowDiscard } from "@kikstart/filter-grid/edit";

import { useFormat } from "../../ui/messages.tsx";
import type { PanelEditActionsProps } from "../../ui/row-panel-edit.ts";
import { useStoreValue } from "../../ui/use-store-value.ts";
import { useRowEditSession } from "../panel-edit-state.ts";

interface FailureNoteProps {
  failure: string | null;
}

function FailureNote({ failure }: FailureNoteProps) {
  if (failure === null) {
    return null;
  }
  return (
    <p className="fg-row-panel-note" role="alert" data-row-panel-failure="">
      <bdi>{failure}</bdi>
    </p>
  );
}

interface DiscardNoteProps {
  discarded: RowDiscard | null;
  openKey: string | null;
}

function DiscardNote({ discarded, openKey }: DiscardNoteProps) {
  const format = useFormat();
  if (discarded === null || discarded.key !== openKey) {
    return null;
  }
  return (
    <p className="fg-row-panel-note" role="status" data-row-panel-discarded="">
      <bdi>{format("edit-discarded", { count: discarded.changes })}</bdi>
    </p>
  );
}

export function PanelNotes({ open }: PanelEditActionsProps) {
  const session = useRowEditSession();
  const status = useStoreValue(session.status.subscribe, session.status.get);
  return (
    <>
      <FailureNote failure={status.key === open.key ? status.failure : null} />
      <DiscardNote discarded={status.discarded} openKey={open.key} />
    </>
  );
}
