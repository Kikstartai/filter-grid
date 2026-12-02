"use client";

import {
  createTooltipController,
  Tooltip,
  TooltipContent,
} from "@ui-sdk/react/tooltip";
import { useDeferredValue, useState } from "react";

import { getField, toEditKey } from "@kikstart/query-grid";

import { useMessages } from "../../components/messages.tsx";
import { useStoreValue } from "../../components/use-store-value.ts";
import { useQueryGridMeta } from "../../react/query-grid-context.tsx";
import type { CellTip } from "./cell-tip.ts";
import { describeDraft, listReadOnlyReasons } from "./edit-text.ts";
import type { EditSession } from "./edit-session.ts";
import { useAnchoredTip } from "./use-anchored-tip.ts";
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
      {Object.entries(listReadOnlyReasons(def.fields, editable, messages)).map(
        ([key, reason]) => (
          <span key={key} id={noteId(def.id, "locked", key)}>
            <bdi>{reason}</bdi>
          </span>
        ),
      )}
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
        const field = getField(def, draft.field);
        return field
          ? [
              <span
                key={toEditKey(draft.id, draft.field)}
                id={noteId(def.id, "cell", draft.id, draft.field)}
              >
                <bdi>{describeDraft(text, field, draft)}</bdi>
              </span>,
            ]
          : [];
      })}
    </div>
  );
}

function readReason(tip: CellTip): string {
  return tip.reason;
}

export function ReasonTip({ session }: SessionProps) {
  const [tip] = useState(() => createTooltipController<string>());
  const target = useStoreValue(
    session.sheet.subscribeActive,
    session.problems.getTip,
  );
  useAnchoredTip(tip, session.sheet, target, readReason);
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
