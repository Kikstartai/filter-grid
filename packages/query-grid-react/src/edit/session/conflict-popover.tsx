"use client";

import {
  createPopoverController,
  Popover,
  PopoverContent,
} from "@ui-sdk/react/popover";
import { useEffect, useState } from "react";

import { useStoreValue } from "../../components/use-store-value.ts";
import { ConflictChoice } from "../components/conflict-choice.tsx";
import type { EditSession } from "./edit-session.ts";

interface ConflictPopoverProps {
  session: EditSession;
}

// A conflict opens beside its cell with both ways out; focus stays on the cell, and the edit bar offers the same two from the keyboard.
export function ConflictPopover({ session }: ConflictPopoverProps) {
  const [popover] = useState(() => createPopoverController<string>());
  const target = useStoreValue(
    session.sheet.subscribeActive,
    session.conflicts.getConflictTip,
  );
  useEffect(() => {
    if (target === null) {
      popover.close();
      return;
    }
    const [id, field] = JSON.parse(target) as [string, string, string];
    const anchor = session.sheet.getCellElement({ id, field });
    if (!anchor) {
      popover.close();
      return;
    }
    void popover.open({ payload: target, anchor });
  }, [target, popover, session]);
  const settle = (payload: string | undefined, mine: boolean) => {
    if (!payload) {
      return;
    }
    const [id, field] = JSON.parse(payload) as [string, string, string];
    if (mine) {
      session.conflicts.keepMine([{ id, field }]);
    } else {
      session.conflicts.takeTheirs([{ id, field }]);
    }
    session.sheet.focusGrid();
  };
  return (
    <Popover controller={popover}>
      <PopoverContent<string>
        className="qg-edit-conflict"
        data-part="edit-conflict"
        initialFocus="none"
        finalFocus="none"
        side="bottom"
        align="start"
      >
        {(state) => (
          <ConflictChoice
            reason={
              state.payload ? (JSON.parse(state.payload) as string[])[2] : ""
            }
            onKeepMine={() => settle(state.payload, true)}
            onTakeTheirs={() => settle(state.payload, false)}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}
