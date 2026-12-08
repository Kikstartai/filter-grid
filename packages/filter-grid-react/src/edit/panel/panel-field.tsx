"use client";

import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@ui-sdk/react/field";
import { createInputController, Input } from "@ui-sdk/react/input";
import {
  use,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";

import {
  readRowKey,
  type BaseFieldDef,
  type GridRow,
} from "@kikstart/filter-grid";
import {
  describeDraft,
  resolveReadOnlyReason,
  type Draft,
  type RowEdit,
} from "@kikstart/filter-grid/edit";

import { useFilterGridMeta } from "../../provider/filter-grid-context.tsx";
import { LockIcon } from "../../ui/icons.tsx";
import { useFormat } from "../../ui/messages.tsx";
import type { PanelFieldRowProps } from "../../ui/row-panel-edit.ts";
import { useStoreValue } from "../../ui/use-store-value.ts";
import { ConflictActions } from "../components/conflict-choice.tsx";
import { PanelEditStateContext } from "../panel-edit-state.ts";
import { useEditable, useEditText } from "../use-edit-settings.ts";

interface LockedFieldProps {
  field: BaseFieldDef;
  reason: string;
  children: PanelFieldRowProps["children"];
}

function LockedField({ field, reason, children }: LockedFieldProps) {
  const format = useFormat();
  return (
    <div
      className="qg-row-panel-field"
      data-panel-field={field.key}
      data-read-only=""
    >
      <dt>
        <bdi>{field.label}</bdi>
        <span
          className="qg-header-lock"
          role="img"
          aria-label={format("edit-locked")}
          title={reason}
          data-panel-lock={field.key}
        >
          <LockIcon />
        </span>
      </dt>
      <dd>{children}</dd>
    </div>
  );
}

interface FieldNoteProps {
  field: BaseFieldDef;
  draft: Draft | null;
}

function FieldNote({ field, draft }: FieldNoteProps) {
  const text = useEditText();
  if (!draft) {
    return null;
  }
  if (draft.type === "changed") {
    return (
      <FieldDescription className="qg-row-panel-changed">
        <bdi>{describeDraft(text, field, draft)}</bdi>
      </FieldDescription>
    );
  }
  return (
    <FieldError match data-panel-problem={draft.type}>
      <bdi>{describeDraft(text, field, draft)}</bdi>
    </FieldError>
  );
}

interface ConflictProps {
  draft: Draft | null;
  onKeepMine: () => void;
  onTakeTheirs: () => void;
}

function Conflict({ draft, onKeepMine, onTakeTheirs }: ConflictProps) {
  if (draft?.type !== "conflict") {
    return null;
  }
  return (
    <ConflictActions
      where="panel"
      onKeepMine={onKeepMine}
      onTakeTheirs={onTakeTheirs}
    />
  );
}

interface TextFieldRowProps {
  session: RowEdit;
  row: GridRow;
  field: BaseFieldDef;
}

function TextFieldRow({ session, row, field }: TextFieldRowProps) {
  const { def } = useFilterGridMeta();
  const id = readRowKey(def, row);
  const draft = useStoreValue(session.drafts.subscribe, () =>
    session.drafts.getDraft(id, field.key),
  );
  const [controller] = useState(createInputController);
  const [initial] = useState(() => session.readText(row, field.key));
  const saved = row[field.key] ?? null;
  const shown = useRef(saved);
  useEffect(() => {
    if (
      shown.current === saved ||
      session.drafts.getDraft(id, field.key) !== null ||
      session.status.get().typing === field.key
    ) {
      return;
    }
    shown.current = saved;
    controller.setValue(session.readText(row, field.key));
  });
  const problem = draft !== null && draft.type !== "changed";
  const cancelOwnEdit = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Escape" || !session.cancelField(field.key)) {
      return;
    }
    event.preventDefault();
    controller.setValue(session.readText(row, field.key));
  };
  return (
    <Field
      className="qg-row-panel-field"
      data-panel-field={field.key}
      data-edit-mark={draft?.type}
      invalid={problem || undefined}
    >
      <dt>
        <FieldLabel>
          <bdi>{field.label}</bdi>
        </FieldLabel>
      </dt>
      <dd>
        <Input
          controller={controller}
          className="qg-row-panel-input"
          defaultValue={initial}
          data-panel-editor={field.key}
          autoComplete="off"
          onValueChange={(value, details) => {
            if (details.reason === "input-change") {
              session.type(row, field.key, value, shown.current);
            }
          }}
          onBlur={session.commitTyping}
          onKeyDown={cancelOwnEdit}
        />
        <FieldNote field={field} draft={draft} />
        <Conflict
          draft={draft}
          onKeepMine={() => session.keepMine(row, field.key)}
          onTakeTheirs={() => {
            session.takeTheirs(row, field.key);
            shown.current = saved;
            controller.setValue(session.readText(row, field.key));
          }}
        />
      </dd>
    </Field>
  );
}

export function PanelFieldRow({ row, field, children }: PanelFieldRowProps) {
  const session = use(PanelEditStateContext)?.session ?? null;
  const editable = useEditable();
  const format = useFormat();
  const reason = resolveReadOnlyReason(field, editable, format);
  if (session === null || reason !== null) {
    return (
      <LockedField field={field} reason={reason ?? ""}>
        {children}
      </LockedField>
    );
  }
  return <TextFieldRow session={session} row={row} field={field} />;
}
