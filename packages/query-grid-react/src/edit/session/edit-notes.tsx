"use client";

import {
  createTooltipController,
  Tooltip,
  TooltipContent,
} from "@ui-sdk/react/tooltip";
import { useDeferredValue, useEffect, useState } from "react";

import { toEditKey } from "@kikstart/query-grid";

import { useMessages } from "../../components/messages.tsx";
import { useStoreValue } from "../../components/use-store-value.ts";
import { useQueryGridMeta } from "../../react/query-grid-context.tsx";
import { describeDraft, resolveReadOnlyReason } from "./edit-text.ts";
import type { EditSession } from "./edit-session.ts";
import { noteId, useEditable, useEditText } from "../use-edit-settings.ts";

interface SessionProps {
  session: EditSession;
}

export function LockedNotes() {
  const { def } = useQueryGridMeta();
  const editable = useEditable();
  const messages = useMessages();
  return (
    <div hidden>
      {def.fields.flatMap((field) => {
        const reason = resolveReadOnlyReason(field, editable, messages);
        return reason === null
          ? []
          : [
              <span key={field.key} id={noteId(def.id, "locked", field.key)}>
                <bdi>{reason}</bdi>
              </span>,
            ];
      })}
    </div>
  );
}

// A cell's description lives outside the cell, so the cell's own text stays its value.
export function DraftNotes({ session }: SessionProps) {
  const { def } = useQueryGridMeta();
  const text = useEditText();
  const { drafts } = session;
  const listed = useDeferredValue(
    useStoreValue(drafts.subscribe, drafts.listProblems),
  );
  return (
    <div hidden>
      <span id={noteId(def.id, "changed")}>
        <bdi>{text.messages.editChanged}</bdi>
      </span>
      {listed.flatMap((draft) => {
        const field = def.fields.find((item) => item.key === draft.field);
        return field
          ? [
              <span
                key={toEditKey(draft.id, draft.field)}
                id={noteId(def.id, draft.id, draft.field)}
              >
                <bdi>{describeDraft(text, field, draft)}</bdi>
              </span>,
            ]
          : [];
      })}
    </div>
  );
}

export function ReasonTip({ session }: SessionProps) {
  const [tip] = useState(() => createTooltipController<string>());
  const target = useStoreValue(
    session.sheet.subscribeActive,
    session.problems.getTip,
  );
  useEffect(() => {
    if (target === null) {
      tip.close();
      return;
    }
    const [id, field, reason] = JSON.parse(target) as [string, string, string];
    const anchor = session.sheet.getCellElement({ id, field });
    if (!anchor) {
      tip.close();
      return;
    }
    void tip.open({ payload: reason, anchor });
  }, [target, tip, session]);
  return (
    <Tooltip controller={tip}>
      <TooltipContent<string>
        className="qg-cell-tooltip qg-edit-reason"
        data-part="edit-reason"
      >
        {(state) => <bdi>{state.payload}</bdi>}
      </TooltipContent>
    </Tooltip>
  );
}
