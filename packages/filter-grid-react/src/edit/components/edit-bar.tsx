"use client";

import { Button } from "@ui-sdk/react/button";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";

import { useFormat } from "../../components/messages.tsx";

export interface EditBarProps {
  bind?: (el: HTMLDivElement | null) => void;
  changes: number;
  problems: number;
  conflicts: number;
  activeConflict: boolean;
  unavailableReason: string | null;
  saving: boolean;
  failure: string | null;
  onSave: () => void;
  onCancel: () => void;
  onNextProblem: () => void;
  onKeepMine: () => void;
  onTakeTheirs: () => void;
  onKeepAllMine: () => void;
  onTakeAllTheirs: () => void;
  onLeave: () => void;
}

interface ProblemsProps {
  count: number;
  onNextProblem: () => void;
}

function Problems({ count, onNextProblem }: ProblemsProps) {
  const format = useFormat();
  if (count === 0) {
    return null;
  }
  return (
    <Button
      data-variant="destructive"
      data-edit-problems={count}
      title={format("edit-next-problem")}
      onClick={onNextProblem}
    >
      <bdi>{format("edit-problems", { count: count })}</bdi>
    </Button>
  );
}

interface ConflictProps {
  shown: boolean;
  mine: string;
  theirs: string;
  scope: string;
  onMine: () => void;
  onTheirs: () => void;
}

function ConflictActions({
  shown,
  mine,
  theirs,
  scope,
  onMine,
  onTheirs,
}: ConflictProps) {
  if (!shown) {
    return null;
  }
  return (
    <>
      <Button data-edit-keep-mine={scope} onClick={onMine}>
        {mine}
      </Button>
      <Button data-edit-take-theirs={scope} onClick={onTheirs}>
        {theirs}
      </Button>
    </>
  );
}

interface NoteProps {
  text: string | null;
  type: "unavailable" | "failure";
}

export function Note({ text, type }: NoteProps) {
  if (!text) {
    return null;
  }
  return (
    <bdi className="qg-edit-note" data-edit-note={type}>
      {text}
    </bdi>
  );
}

export function EditBar({ bind, ...props }: EditBarProps) {
  const format = useFormat();
  const held = props.unavailableReason !== null || props.saving;
  const leave = (event: ReactKeyboardEvent) => {
    if (event.key === "F6") {
      event.preventDefault();
      props.onLeave();
    }
  };
  return (
    <div
      ref={bind}
      className="qg-edit-bar"
      role="group"
      aria-label={format("edit-bar")}
      data-part="edit-bar"
      onKeyDown={leave}
    >
      <bdi className="qg-edit-changes" data-edit-changes={props.changes}>
        {format("edit-changes", { count: props.changes })}
      </bdi>
      <Problems count={props.problems} onNextProblem={props.onNextProblem} />
      <ConflictActions
        shown={props.activeConflict}
        scope="cell"
        mine={format("edit-keep-mine")}
        theirs={format("edit-take-theirs")}
        onMine={props.onKeepMine}
        onTheirs={props.onTakeTheirs}
      />
      <ConflictActions
        shown={props.conflicts > 1}
        scope="all"
        mine={format("edit-keep-all-mine")}
        theirs={format("edit-take-all-theirs")}
        onMine={props.onKeepAllMine}
        onTheirs={props.onTakeAllTheirs}
      />
      <span className="qg-edit-spacer" />
      <Note
        text={props.changes > 0 ? props.unavailableReason : null}
        type="unavailable"
      />
      <Note text={props.failure} type="failure" />
      <Button data-edit-cancel onClick={props.onCancel}>
        {format("edit-cancel")}
      </Button>
      <Button
        data-variant={held ? undefined : "solid"}
        data-edit-save
        data-unavailable={held ? "" : undefined}
        aria-disabled={held ? true : undefined}
        title={props.unavailableReason ?? undefined}
        onClick={props.onSave}
      >
        {props.saving ? format("edit-saving") : format("edit-save")}
      </Button>
    </div>
  );
}
