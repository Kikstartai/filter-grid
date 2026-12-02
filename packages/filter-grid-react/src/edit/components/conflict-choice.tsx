"use client";

import { Button } from "@ui-sdk/react/button";

import { useMessages } from "../../components/messages.tsx";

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
  const messages = useMessages();
  return (
    <div className="qg-edit-conflict-body">
      <bdi data-edit-conflict-reason>{reason}</bdi>
      <div className="qg-edit-conflict-actions">
        <Button
          data-size="sm"
          data-edit-keep-mine="popover"
          onClick={onKeepMine}
        >
          {messages.editKeepMine}
        </Button>
        <Button
          data-size="sm"
          data-edit-take-theirs="popover"
          onClick={onTakeTheirs}
        >
          {messages.editTakeTheirs}
        </Button>
      </div>
    </div>
  );
}
