"use client";

import { announce } from "@ui-sdk/core";
import {
  createPopoverController,
  Popover,
  PopoverContent,
} from "@ui-sdk/react/popover";
import { usePrimitive } from "@ui-sdk/react/primitive";
import {
  createTooltipController,
  Tooltip,
  TooltipContent,
} from "@ui-sdk/react/tooltip";
import { useDeferredValue, useEffect, useLayoutEffect, useState } from "react";

import {
  DEFAULT_LIMITS,
  formatCount,
  toEditKey,
  type GridRow,
} from "@kikstart/query-grid";
import type { Draft, RowDrafts } from "@kikstart/query-grid/edit";

import type { FieldDef } from "../components/fields.ts";
import type {
  EditCellView,
  EditRowProps,
  EditRowView,
  EditorProps,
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
import { ConflictChoice } from "./components/conflict-choice.tsx";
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
import { createHistoryGuard, type HistoryGuard } from "./history-guard.ts";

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

// Every changed cell says the same thing, so they share one description; only a problem has its own.
function resolveNote(
  grid: string,
  id: string,
  field: string,
  draft: Draft | null,
  lockedNote: string | null,
): string | null {
  if (!draft) {
    return lockedNote;
  }
  return draft.kind === "changed"
    ? noteId(grid, "changed")
    : noteId(grid, id, field);
}

interface RowViewInput {
  controller: EditController;
  grid: string;
  fields: FieldDef[];
  editable: string[];
  text: EditText;
  row: GridRow;
  drafts: RowDrafts | null;
  editingField: string | null;
  matches: boolean;
}

function buildRowView(input: RowViewInput): EditRowView {
  const { controller, grid, fields, text, row, drafts } = input;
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
      describedBy: resolveNote(grid, id, field.key, draft, lockedNote),
      text: draft?.kind === "invalid" ? draft.text : null,
      editing: input.editingField === field.key,
    };
  }
  return { row: shown, unmatched, cells };
}

interface ControlledRowProps extends EditRowProps {
  controller: EditController;
}

function EditRow({ controller, row, children }: ControlledRowProps) {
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
    if (draft.kind === "changed") {
      patched[draft.field] = draft.value;
    }
  }
  return children(
    buildRowView({
      controller,
      grid: def.id,
      fields: def.fields,
      editable,
      text,
      row,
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

interface ControlledEditorProps extends EditorProps {
  controller: EditController;
}

function CellEditor({ controller, field, index }: ControlledEditorProps) {
  const messages = useMessages();
  const locale = useLocale();
  return (
    <CellInput
      label={messages.editorLabel({
        label: field.label,
        row: formatCount(index + 1, locale),
      })}
      bind={controller.bindInput}
      onBlur={controller.endEdit}
    />
  );
}

function createEditorComponent(
  controller: EditController,
): GridEditing["Editor"] {
  return function BoundCellEditor(props: EditorProps) {
    return <CellEditor controller={controller} {...props} />;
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
  const listed = useDeferredValue(
    useStoreValue(drafts.subscribe, drafts.listProblems),
  );
  return (
    <div hidden>
      <span id={noteId(def.id, "changed")}>{text.messages.editChanged}</span>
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

// A conflict opens beside its cell with both ways out; focus stays on the cell, and the edit bar offers the same two from the keyboard.
function ConflictPopover({ controller }: ControlledProps) {
  const [popover] = useState(() => createPopoverController<string>());
  const target = useStoreValue(
    controller.subscribeActive,
    controller.getConflictTip,
  );
  useEffect(() => {
    if (target === null) {
      popover.close();
      return;
    }
    const [id, field] = JSON.parse(target) as [string, string, string];
    const anchor = controller.getCellElement({ id, field });
    if (!anchor) {
      popover.close();
      return;
    }
    void popover.open({ payload: target, anchor });
  }, [target, popover, controller]);
  const settle = (payload: string | undefined, mine: boolean) => {
    if (!payload) {
      return;
    }
    const [id, field] = JSON.parse(payload) as [string, string, string];
    if (mine) {
      controller.keepMine([{ id, field }]);
    } else {
      controller.takeTheirs([{ id, field }]);
    }
    controller.focusGrid();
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

// The bar is drawn a beat after the cells: a key press paints its own cell first and never waits on the count.
function SessionBar({ controller }: ControlledProps) {
  const summary = useDeferredValue(
    useStoreValue(controller.drafts.subscribe, controller.drafts.getSummary),
  );
  const session = useStoreValue(
    controller.session.subscribe,
    controller.session.get,
  );
  const activeConflict = useDeferredValue(
    useStoreValue(controller.subscribeActive, controller.isActiveConflict),
  );
  const held = resolveHeldReason(summary, useEditLimit(), useEditText());
  const active = () => {
    const draft = controller.getActiveDraft();
    return draft ? [draft] : [];
  };
  return (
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
  );
}

function isPromptOpen(controller: EditController): boolean {
  return controller.session.get().prompt !== null;
}

function SessionPrompt({ controller }: ControlledProps) {
  const open = useStoreValue(controller.session.subscribe, () =>
    isPromptOpen(controller),
  );
  const editLimit = useEditLimit();
  const text = useEditText();
  const summary = useStoreValue(
    controller.drafts.subscribe,
    controller.drafts.getSummary,
  );
  if (!open) {
    return null;
  }
  return (
    <UnsavedPrompt
      open
      changes={summary.changes}
      heldReason={
        summary.changes > 0 ? resolveHeldReason(summary, editLimit, text) : null
      }
      onAnswer={(answer) => {
        void controller.answerPrompt(answer).then(() => {
          if (answer === "keep") {
            controller.focusGrid();
          }
        });
      }}
    />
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

function useLeaveGuards(
  controller: EditController,
  history: HistoryGuard,
): void {
  useEffect(() => {
    const stopHistory = history.start({
      hasDrafts: () => controller.drafts.getSummary().changes > 0,
      subscribe: controller.drafts.subscribe,
      holdLeave: controller.holdLeave,
    });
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
      stopHistory();
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", hold, true);
    };
  }, [controller, history]);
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
  const [history] = useState(createHistoryGuard);
  const [controller] = useState(() =>
    createEditController({
      release: history.release,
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
  const [Editor] = useState(() => createEditorComponent(controller));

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
      Editor,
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
  }, [onReady, Row, Editor, controller, def, editable, messages]);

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

  useLeaveGuards(controller, history);

  return (
    <>
      <SessionBar controller={controller} />
      <SessionPrompt controller={controller} />
      <LockedNotes />
      <DraftNotes controller={controller} />
      <ReasonTip controller={controller} />
      <ConflictPopover controller={controller} />
    </>
  );
}
