"use client";

import { Button } from "@ui-sdk/react/button";

import { useFormat } from "../../ui/messages.tsx";

export interface ConflictActionsProps {
  where: "popover" | "panel";
  onKeepMine: () => void;
  onTakeTheirs: () => void;
}

export function ConflictActions({
  where,
  onKeepMine,
  onTakeTheirs,
}: ConflictActionsProps) {
  const format = useFormat();
  return (
    <div className="qg-edit-conflict-actions">
      <Button data-size="sm" data-edit-keep-mine={where} onClick={onKeepMine}>
        <bdi>{format("edit-keep-mine")}</bdi>
      </Button>
      <Button
        data-size="sm"
        data-edit-take-theirs={where}
        onClick={onTakeTheirs}
      >
        <bdi>{format("edit-take-theirs")}</bdi>
      </Button>
    </div>
  );
}

export interface ConflictChoiceProps {
  reason: string;
  onKeepMine: () => void;
  onTakeTheirs: () => void;
}

export function ConflictChoice({
  reason,
  onKeepMine,
  onTakeTheirs,
}: ConflictChoiceProps) {
  return (
    <div className="qg-edit-conflict-body">
      <bdi data-edit-conflict-reason>{reason}</bdi>
      <ConflictActions
        where="popover"
        onKeepMine={onKeepMine}
        onTakeTheirs={onTakeTheirs}
      />
    </div>
  );
}
