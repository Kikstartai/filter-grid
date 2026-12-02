"use client";

import { Button } from "@ui-sdk/react/button";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";

import {
  countParams,
  useLocale,
  useMessages,
} from "../../components/messages.tsx";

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
  const messages = useMessages();
  const locale = useLocale();
  if (count === 0) {
    return null;
  }
  return (
    <Button
      className="qg-edit-problems"
      data-edit-problems={count}
      title={messages.editNextProblem}
      onClick={onNextProblem}
    >
      <bdi>{messages.editProblems(countParams(count, locale))}</bdi>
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
  kind: "unavailable" | "failure";
}

function Note({ text, kind }: NoteProps) {
  if (!text) {
    return null;
  }
  return (
    <bdi className="qg-edit-note" data-edit-note={kind}>
      {text}
    </bdi>
  );
}

export function EditBar({ bind, ...props }: EditBarProps) {
  const messages = useMessages();
  const locale = useLocale();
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
      aria-label={messages.editBar}
      data-part="edit-bar"
      onKeyDown={leave}
    >
      <bdi className="qg-edit-changes" data-edit-changes={props.changes}>
        {messages.editChanges(countParams(props.changes, locale))}
      </bdi>
      <Problems count={props.problems} onNextProblem={props.onNextProblem} />
      <ConflictActions
        shown={props.activeConflict}
        scope="cell"
        mine={messages.editKeepMine}
        theirs={messages.editTakeTheirs}
        onMine={props.onKeepMine}
        onTheirs={props.onTakeTheirs}
      />
      <ConflictActions
        shown={props.conflicts > 1}
        scope="all"
        mine={messages.editKeepAllMine}
        theirs={messages.editTakeAllTheirs}
        onMine={props.onKeepAllMine}
        onTheirs={props.onTakeAllTheirs}
      />
      <span className="qg-edit-spacer" />
      <Note
        text={props.changes > 0 ? props.unavailableReason : null}
        kind="unavailable"
      />
      <Note text={props.failure} kind="failure" />
      <Button data-edit-cancel onClick={props.onCancel}>
        {messages.editCancel}
      </Button>
      <Button
        data-variant="solid"
        data-edit-save
        data-unavailable={held ? "" : undefined}
        className="qg-edit-save"
        aria-disabled={held ? true : undefined}
        title={props.unavailableReason ?? undefined}
        onClick={props.onSave}
      >
        {props.saving ? messages.editSaving : messages.editSave}
      </Button>
    </div>
  );
}
