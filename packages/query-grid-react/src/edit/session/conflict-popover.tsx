"use client";

import {
  createPopoverController,
  Popover,
  PopoverContent,
} from "@ui-sdk/react/popover";
import { useState } from "react";

import { useStoreValue } from "../../components/use-store-value.ts";
import { ConflictChoice } from "../components/conflict-choice.tsx";
import type { CellTip } from "./cell-tip.ts";
import type { EditSession } from "./edit-session.ts";
import { useAnchoredTip } from "./use-anchored-tip.ts";

interface ConflictPopoverProps {
  session: EditSession;
}

function asPayload(tip: CellTip): CellTip {
  return tip;
}

// A conflict opens beside its cell with both ways out; focus stays on the cell, and the edit bar offers the same two from the keyboard.
export function ConflictPopover({ session }: ConflictPopoverProps) {
  const [popover] = useState(() => createPopoverController<CellTip>());
  const target = useStoreValue(
    session.sheet.subscribeActive,
    session.conflicts.getConflictTip,
  );
  useAnchoredTip(popover, session.sheet, target, asPayload);
  const settle = (tip: CellTip | undefined, mine: boolean) => {
    if (!tip) {
      return;
    }
    if (mine) {
      session.drafts.keepMine([tip]);
    } else {
      session.drafts.takeTheirs([tip]);
    }
    session.sheet.focusGrid();
  };
  return (
    <Popover controller={popover}>
      <PopoverContent<CellTip>
        className="qg-edit-conflict"
        data-part="edit-conflict"
        initialFocus="none"
        finalFocus="none"
        side="bottom"
        align="start"
      >
        {(state) => (
          <ConflictChoice
            reason={state.payload?.reason ?? ""}
            onKeepMine={() => settle(state.payload, true)}
            onTakeTheirs={() => settle(state.payload, false)}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}
