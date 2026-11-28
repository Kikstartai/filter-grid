"use client";

import { announce } from "@ui-sdk/core";
import { usePrimitive } from "@ui-sdk/react/primitive";
import {
  createTooltipController,
  Tooltip,
  TooltipContent,
} from "@ui-sdk/react/tooltip";
import { useEffect, useLayoutEffect, useState } from "react";

import {
  DEFAULT_LIMITS,
  formatCount,
  toEditKey,
  type GridRow,
} from "@kikstart/query-grid";
import type { RowDrafts } from "@kikstart/query-grid/edit";

import type { FieldDef } from "../components/fields.ts";
import type {
  EditCellView,
  EditRowProps,
  EditRowView,
  GridEditing,
} from "../components/grid-editing.ts";
import {
  useCurrency,
  useLocale,
  useMessages,
} from "../components/messages.tsx";
import { useStoreValue } from "../components/use-store-value.ts";
import {
  useQueryGridMeta,
  useQueryGridState,
} from "../react/query-grid-context.tsx";
import { useLimitsState, useQueryState } from "../react/query-grid-hooks.ts";
import { cellEditor } from "./cell-editor.ts";
import { CellInput } from "./components/cell-input.tsx";
import { EditBar } from "./components/edit-bar.tsx";
import { UnsavedPrompt } from "./components/unsaved-prompt.tsx";
import {
  createEditController,
  describeDraft,
  resolveHeldReason,
  resolveReadOnlyReason,
  type EditController,
  type EditText,
} from "./edit-controller.ts";

const NOT_EDITABLE: string[] = [];

function noteId(grid: string, ...parts: string[]): string {
  return ["qg-edit", grid, ...parts].join("-").replace(/[^\w-]/g, "_");
}

function useEditText(): EditText {
  return {
    messages: useMessages(),
    locale: useLocale(),
    currency: useCurrency(),
  };
}

function useEditable(): string[] {
  return useLimitsState()?.editable ?? NOT_EDITABLE;
}

function useEditLimit(): number {
  return useLimitsState()?.editLimit ?? DEFAULT_LIMITS.editLimit;
}

interface RowViewInput {
  controller: EditController;
  grid: string;
  fields: FieldDef[];
  editable: string[];
  text: EditText;
  row: GridRow;
  index: number;
  drafts: RowDrafts | null;
  editingField: string | null;
  matches: boolean;
}

function buildRowView(input: RowViewInput): EditRowView {
  const { controller, grid, fields, text, row, index, drafts } = input;
  const id = controller.keyOf(row);
  const shown: GridRow = { ...row };
  const unmatched = input.matches ? null : text.messages.editUnmatched;
  const cells: Record<string, EditCellView> = {};
  for (const field of fields) {
    const draft = drafts?.[field.key] ?? null;
    const lockedReason = resolveReadOnlyReason(
      field,
      input.editable,
      text.messages,
    );
    if (draft) {
      shown[field.key] =
        draft.kind === "conflict" ? draft.current : draft.value;
    }
    const lockedNote =
      lockedReason === null ? null : noteId(grid, "locked", field.key);
    cells[field.key] = {
      mark: draft?.kind ?? null,
      readOnly: lockedReason !== null,
      reason: draft
        ? [describeDraft(text, field, draft), unmatched]
            .filter(Boolean)
            .join(" ")
        : null,
      describedBy: draft ? noteId(grid, id, field.key) : lockedNote,
      text: draft?.kind === "invalid" ? draft.text : null,
      editor:
        input.editingField === field.key ? (
          <CellInput
            label={text.messages.editorLabel({
              label: field.label,
              row: formatCount(index + 1, text.locale),
            })}
            bind={controller.bindInput}
            onBlur={controller.endEdit}
          />
        ) : null,
    };
  }
  return { row: shown, unmatched, cells };
}

interface ControlledRowProps extends EditRowProps {
  controller: EditController;
}

function EditRow({ controller, row, index, children }: ControlledRowProps) {
  const { def, source } = useQueryGridMeta();
  const text = useEditText();
  const query = useQueryState();
  const editable = useEditable();
  const id = controller.keyOf(row);
  const drafts = useStoreValue(controller.drafts.subscribe, () =>
    controller.drafts.getRow(id),
  );
  const editingField = useStoreValue(controller.subscribeEditing, () =>
    controller.getEditingField(id),
  );
  const patched: GridRow = { ...row };
  for (const draft of Object.values(drafts ?? {})) {
    patched[draft.field] = draft.value;
  }
  return children(
    buildRowView({
      controller,
      grid: def.id,
      fields: def.fields,
      editable,
      text,
      row,
      index,
      drafts,
      editingField,
      matches: drafts === null || source.matchesRow(query, patched),
    }),
  );
}

function createRowComponent(controller: EditController): GridEditing["Row"] {
  return function BoundEditRow(props: EditRowProps) {
    return <EditRow controller={controller} {...props} />;
  };
}

function LockedNotes() {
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
                {reason}
              </span>,
            ];
      })}
    </div>
  );
}

interface ControlledProps {
  controller: EditController;
}

// A cell's description lives outside the cell, so the cell's own text stays its value.
function DraftNotes({ controller }: ControlledProps) {
  const { def } = useQueryGridMeta();
  const text = useEditText();
  const { drafts } = controller;
  const listed = useStoreValue(drafts.subscribe, drafts.listDrafts);
  return (
    <div hidden>
      {listed.flatMap((draft) => {
        const field = def.fields.find((item) => item.key === draft.field);
        return field
          ? [
              <span
                key={toEditKey(draft.id, draft.field)}
                id={noteId(def.id, draft.id, draft.field)}
              >
                {describeDraft(text, field, draft)}
              </span>,
            ]
          : [];
      })}
    </div>
  );
}

function ReasonTip({ controller }: ControlledProps) {
  const [tip] = useState(() => createTooltipController<string>());
  const target = useStoreValue(controller.subscribeActive, controller.getTip);
  useEffect(() => {
    if (target === null) {
      tip.close();
      return;
    }
    const [id, field, reason] = JSON.parse(target) as [string, string, string];
    const anchor = controller.getCellElement({ id, field });
    if (!anchor) {
      tip.close();
      return;
    }
    void tip.open({ payload: reason, anchor });
  }, [target, tip, controller]);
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

function SessionBar({ controller }: ControlledProps) {
  const summary = useStoreValue(
    controller.drafts.subscribe,
    controller.drafts.getSummary,
  );
  const session = useStoreValue(
    controller.session.subscribe,
    controller.session.get,
  );
  const activeConflict = useStoreValue(
    controller.subscribeActive,
    controller.isActiveConflict,
  );
  const held = resolveHeldReason(summary, useEditLimit(), useEditText());
  const active = () => {
    const draft = controller.getActiveDraft();
    return draft ? [draft] : [];
  };
  return (
    <>
      <EditBar
        bind={controller.attachBar}
        changes={summary.changes}
        problems={summary.problems}
        conflicts={summary.conflicts}
        activeConflict={activeConflict}
        heldReason={held}
        saving={session.saving}
        failure={session.failure}
        onSave={() => void controller.save()}
        onCancel={controller.cancel}
        onNextProblem={controller.goToProblem}
        onKeepMine={() => controller.keepMine(active())}
        onTakeTheirs={() => controller.takeTheirs(active())}
        onKeepAllMine={() => controller.keepMine()}
        onTakeAllTheirs={() => controller.takeTheirs()}
        onLeave={controller.focusGrid}
      />
      <UnsavedPrompt
        open={session.prompt !== null}
        changes={summary.changes}
        heldReason={summary.changes > 0 ? held : null}
        onAnswer={(answer) => {
          void controller.answerPrompt(answer).then(() => {
            if (answer === "keep") {
              controller.focusGrid();
            }
          });
        }}
      />
    </>
  );
}

function getLeavingLink(event: MouseEvent): HTMLAnchorElement | null {
  const plain =
    event.button === 0 &&
    !event.defaultPrevented &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.altKey;
  const link =
    plain && event.target instanceof Element
      ? event.target.closest<HTMLAnchorElement>("a[href]")
      : null;
  if (!link || link.target === "_blank" || link.hasAttribute("download")) {
    return null;
  }
  const next = new URL(link.href, window.location.href);
  const stays =
    next.origin === window.location.origin &&
    next.pathname === window.location.pathname;
  return stays ? null : link;
}

function useLeaveGuards(controller: EditController): void {
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (controller.drafts.getSummary().changes > 0) {
        event.preventDefault();
      }
    };
    const hold = (event: MouseEvent) => {
      const link = getLeavingLink(event);
      const held =
        link !== null &&
        controller.holdLeave(() => window.location.assign(link.href));
      if (held) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", hold, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", hold, true);
    };
  }, [controller]);
}

export interface EditSessionProps {
  onReady: (editing: GridEditing | null) => void;
}

export function EditSession({ onReady }: EditSessionProps) {
  const { query, rows, count, total, facet } = useQueryGridState();
  const { def, source } = useQueryGridMeta();
  const text = useEditText();
  const editable = useEditable();
  const editLimit = useEditLimit();
  const [controller] = useState(() =>
    createEditController({
      def,
      source,
      query,
      rows,
      reloadSummaries: () => {
        count.reload();
        total.reload();
        facet.reload();
      },
      announce: (message) => announce(message),
      text,
    }),
  );
  const handle = usePrimitive(cellEditor, {
    readText: controller.readEditText,
    onCommit: controller.commitText,
  });
  const [Row] = useState(() => createRowComponent(controller));

  useLayoutEffect(() => {
    controller.configure({ text, editable, editLimit });
  });

  useLayoutEffect(
    () =>
      controller.attachEditor({
        edit: handle.api.edit,
        readEditing: () => handle.instance.get().editing,
        subscribe: handle.instance.subscribe,
      }),
    [controller, handle],
  );

  const { messages } = text;
  useEffect(() => {
    onReady({
      Row,
      readOnly: Object.fromEntries(
        def.fields.flatMap((field) => {
          const reason = resolveReadOnlyReason(field, editable, messages);
          return reason === null ? [] : [[field.key, reason]];
        }),
      ),
      connect: controller.connect,
      onCellKeyDown: controller.onCellKeyDown,
      onCellDoubleClick: controller.onCellDoubleClick,
    });
  }, [onReady, Row, controller, def, editable, messages]);

  useEffect(() => () => onReady(null), [onReady]);

  useEffect(() => {
    query.setGuard(controller.guard);
    return () => query.setGuard(null);
  }, [query, controller]);

  const { editEntered, editLeft } = messages;
  useEffect(() => {
    announce(editEntered);
    return () => announce(editLeft);
  }, [editEntered, editLeft]);

  useLeaveGuards(controller);

  return (
    <>
      <SessionBar controller={controller} />
      <LockedNotes />
      <DraftNotes controller={controller} />
      <ReasonTip controller={controller} />
    </>
  );
}
