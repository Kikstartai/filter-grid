"use client";

import {
  createTooltipController,
  Tooltip,
  TooltipContent,
} from "@ui-sdk/react/tooltip";
import { use, useDeferredValue, useState } from "react";

import { getField, toEditKey } from "@kikstart/filter-grid";

import { GridEditContext } from "../../components/grid-edit.ts";
import { useStoreValue } from "../../components/use-store-value.ts";
import { useFilterGridMeta } from "../../provider/filter-grid-context.tsx";
import type { CellTip } from "@kikstart/filter-grid/edit";
import { describeDraft } from "@kikstart/filter-grid/edit";
import type { EditSession } from "@kikstart/filter-grid/edit";
import { useAnchoredTip } from "./use-anchored-tip.ts";
import { noteId, useEditText } from "../use-edit-settings.ts";

interface SessionProps {
  session: EditSession;
}

export function LockedNotes() {
  const { def } = useFilterGridMeta();
  const readOnly = use(GridEditContext)?.readOnly ?? {};
  return (
    <div hidden>
      {Object.entries(readOnly).map(([key, reason]) => (
        <span key={key} id={noteId(def.id, "locked", key)}>
          <bdi>{reason}</bdi>
        </span>
      ))}
    </div>
  );
}

// A cell's description lives outside the cell, so the cell's own text stays its value.
export function DraftNotes({ session }: SessionProps) {
  const { def } = useFilterGridMeta();
  const text = useEditText();
  const { drafts } = session;
  const listed = useDeferredValue(
    useStoreValue(drafts.subscribe, drafts.listProblems),
  );
  return (
    <div hidden>
      <span id={noteId(def.id, "changed")}>
        <bdi>{text.format("edit-changed")}</bdi>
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

export function ReasonTip({ session }: SessionProps) {
  const [tip] = useState(() => createTooltipController<CellTip>());
  const target = useStoreValue(
    session.sheet.subscribeActive,
    session.problems.getTip,
  );
  useAnchoredTip(tip, session.sheet, target);
  return (
    <Tooltip controller={tip}>
      <TooltipContent<CellTip>
        className="qg-cell-tooltip qg-edit-reason"
        data-part="edit-reason"
      >
        {(state) => <bdi>{state.payload?.reason}</bdi>}
      </TooltipContent>
    </Tooltip>
  );
}
