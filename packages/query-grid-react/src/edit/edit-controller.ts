import type { GridCell, InlineEdit } from "@ui-sdk/core";

import {
  createEmitter,
  createStore,
  fromEditKey,
  getField,
  readRowKey,
  toEditKey,
  toProblem,
  type DataSource,
  type FieldType,
  type GridRow,
  type GridValue,
  type GuardedChange,
  type Problem,
  type QueryStore,
  type RowStore,
  type Store,
} from "@kikstart/query-grid";
import {
  createDraftStore,
  formatCellText,
  parseCellText,
  type CellRef,
  type Draft,
  type DraftStore,
  type DraftSummary,
} from "@kikstart/query-grid/edit";

import type { FieldDef, GridDef } from "../components/fields.ts";
import type { EditSheet } from "../components/grid-editing.ts";
import {
  countParams,
  formatCell,
  formatProblemMessage,
  type QueryGridMessages,
} from "../components/messages.tsx";

export const EDITOR_TYPES: FieldType[] = ["text"];

export type EditMode = "typing" | "caret";

interface FieldRef extends CellRef {
  fieldDef: FieldDef;
}

export interface EditNotice extends CellRef {
  reason: string;
}

export interface EditSessionState {
  notice: EditNotice | null;
  saving: boolean;
  failure: string | null;
  prompt: GuardedChange | null;
}

export interface EditText {
  messages: QueryGridMessages;
  locale: string;
  currency: string | undefined;
}

export interface EditControllerDeps {
  def: GridDef;
  source: DataSource;
  query: QueryStore;
  rows: RowStore;
  reloadSummaries: () => void;
  announce: (text: string) => void;
  text: EditText;
  release?: () => Promise<void>;
}

export interface EditSettings {
  text: EditText;
  editable: string[];
  editLimit: number;
}

export interface AttachedEditor {
  edit: InlineEdit;
  readEditing: () => string | null;
  subscribe: (listener: () => void) => () => void;
}

export interface EditController {
  drafts: DraftStore;
  session: Store<EditSessionState>;
  configure: (settings: EditSettings) => void;
  attachEditor: (editor: AttachedEditor) => () => void;
  attachBar: (bar: HTMLElement | null) => void;
  subscribeEditing: (listener: () => void) => () => void;
  getEditingField: (rowId: string) => string | null;
  connect: (sheet: EditSheet | null) => void;
  keyOf: (row: GridRow) => string;
  isEditable: (field: FieldDef) => boolean;
  readOnlyReason: (field: FieldDef) => string | null;
  readEditText: (id: string) => string;
  commitText: (id: string, text: string) => void;
  onCellKeyDown: (event: KeyboardEvent, cell: GridCell) => boolean;
  onCellDoubleClick: (event: MouseEvent, cell: GridCell) => void;
  bindInput: (el: HTMLInputElement) => () => void;
  endEdit: () => void;
  getHeldReason: () => string | null;
  save: (stay?: boolean) => Promise<boolean>;
  cancel: () => void;
  goToProblem: () => void;
  getActiveDraft: () => Draft | null;
  subscribeActive: (listener: () => void) => () => void;
  isActiveConflict: () => boolean;
  getTip: () => string | null;
  getConflictTip: () => string | null;
  getCellElement: (ref: CellRef) => HTMLElement | null;
  keepMine: (cells?: CellRef[]) => void;
  takeTheirs: (cells?: CellRef[]) => void;
  focusGrid: () => void;
  guard: (change: GuardedChange) => boolean;
  answerPrompt: (answer: "save" | "discard" | "keep") => Promise<void>;
  holdLeave: (leave: () => void, stay?: () => void) => boolean;
}

interface PendingStart {
  mode: EditMode;
  caret: number | null;
}

function isPlainKey(event: KeyboardEvent): boolean {
  return !event.ctrlKey && !event.metaKey && !event.altKey;
}

function isCommand(event: KeyboardEvent, key: string): boolean {
  return (
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    event.key.toLowerCase() === key
  );
}

const ARROWS: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

// A double click starts with the caret where it landed, read from the cell's text before the input replaces it.
function readCaretAt(event: MouseEvent): number | null {
  if (typeof document === "undefined") {
    return null;
  }
  const position =
    "caretPositionFromPoint" in document
      ? document.caretPositionFromPoint(event.clientX, event.clientY)
      : null;
  return position?.offset ?? null;
}

function isRightToLeft(el: Element | null): boolean {
  return el !== null && getComputedStyle(el).direction === "rtl";
}

// Pure, so a component that renders a reason passes in everything it depends on and the compiler never caches a stale one.
export function resolveReadOnlyReason(
  field: FieldDef,
  editable: string[],
  messages: QueryGridMessages,
): string | null {
  if (!editable.includes(field.key)) {
    return messages.editReadOnly({ label: field.label });
  }
  return EDITOR_TYPES.includes(field.type)
    ? null
    : messages.editNoEditor({ label: field.label });
}

export function resolveHeldReason(
  summary: DraftSummary,
  editLimit: number,
  { messages, locale }: EditText,
): string | null {
  if (summary.changes === 0) {
    return messages.editHeldNothing;
  }
  if (summary.problems > 0) {
    return messages.editHeldProblems(countParams(summary.problems, locale));
  }
  return summary.changes > editLimit
    ? messages.editHeldLimit(countParams(editLimit, locale))
    : null;
}

export function createEditController(deps: EditControllerDeps): EditController {
  const { def, source, query, rows } = deps;
  const drafts = createDraftStore((key) => getField(def, key));
  const session = createStore<EditSessionState>({
    notice: null,
    saving: false,
    failure: null,
    prompt: null,
  });
  let settings: EditSettings = {
    text: deps.text,
    editable: [],
    editLimit: 0,
  };
  let editor: AttachedEditor | null = null;
  let bar: HTMLElement | null = null;
  const editingChanged = createEmitter();
  const readEditing = () => editor?.readEditing() ?? null;
  const focusBar = () =>
    bar
      ?.querySelector<HTMLElement>("[data-edit-problems], [data-edit-save]")
      ?.focus();
  let sheet: EditSheet | null = null;
  let stopSheet: (() => void) | null = null;
  const active = createEmitter();
  let pending: PendingStart = { mode: "typing", caret: null };
  let mode: EditMode = "typing";
  let input: HTMLInputElement | null = null;
  let applying = false;
  let problemAt = -1;

  const patch = (change: Partial<EditSessionState>) =>
    session.set({ ...session.get(), ...change });
  const keyOf = (row: GridRow) => readRowKey(def, row);
  const isEditable = (field: FieldDef) =>
    settings.editable.includes(field.key) && EDITOR_TYPES.includes(field.type);
  const readOnlyReason = (field: FieldDef) =>
    resolveReadOnlyReason(field, settings.editable, settings.text.messages);

  const refOf = (cell: GridCell): FieldRef | null => {
    const row = sheet?.listRows()[cell.row];
    const field = sheet?.listFields()[cell.col];
    return row && field
      ? { id: keyOf(row), field: field.key, fieldDef: field }
      : null;
  };
  const cellOf = (ref: CellRef): GridCell | null => {
    const row = sheet?.listRows().findIndex((item) => keyOf(item) === ref.id);
    const col = sheet
      ?.listFields()
      .findIndex((field) => field.key === ref.field);
    return row !== undefined && col !== undefined && row >= 0 && col >= 0
      ? { row, col }
      : null;
  };
  const baseValue = (ref: CellRef): GridValue => {
    const row = rows.getState().rows.find((item) => keyOf(item) === ref.id);
    return row?.[ref.field] ?? null;
  };
  const textOptions = () => {
    const { locale, currency } = settings.text;
    return { locale, currency };
  };

  const readEditText = (id: string): string => {
    const ref = fromEditKey(id);
    const field = getField(def, ref.field);
    if (!field) {
      return "";
    }
    const draft = drafts.getDraft(ref.id, ref.field);
    if (draft?.text !== null && draft?.text !== undefined) {
      return draft.text;
    }
    return formatCellText(
      field,
      draft ? draft.value : baseValue(ref),
      textOptions(),
    );
  };

  const commitText = (id: string, text: string) => {
    const ref = fromEditKey(id);
    const field = getField(def, ref.field);
    if (!field) {
      return;
    }
    const parsed = parseCellText(field, text, textOptions());
    const expected = baseValue(ref);
    if (parsed.ok) {
      drafts.setValue(ref, parsed.value, expected);
      return;
    }
    drafts.setInvalid(
      ref,
      text,
      { code: parsed.code, params: parsed.params },
      expected,
    );
  };

  const clearNotice = () => {
    if (session.get().notice) {
      patch({ notice: null });
    }
  };
  const refuse = (ref: CellRef, field: FieldDef) => {
    const reason = readOnlyReason(field) ?? "";
    patch({ notice: { id: ref.id, field: ref.field, reason } });
    deps.announce(reason);
  };

  const focusCell = (cell: GridCell, keepRange = false) => {
    const active = sheet?.getActive();
    if (active && active.row === cell.row && active.col === cell.col) {
      sheet?.getCellElement(cell)?.focus({ preventScroll: true });
      return;
    }
    sheet?.focusCell(cell, keepRange);
  };
  const isRanged = (): boolean => {
    const bounds = sheet?.getBounds() ?? null;
    return (
      bounds !== null &&
      (bounds.top !== bounds.bottom || bounds.left !== bounds.right)
    );
  };
  const focusGrid = () => {
    const cell = sheet?.getActive() ?? { row: 0, col: 0 };
    sheet?.focusCell(cell);
    sheet?.getCellElement(cell)?.focus({ preventScroll: true });
  };

  const isCellEditable = (cell: GridCell): boolean => {
    const field = sheet?.listFields()[cell.col];
    return field !== undefined && isEditable(field);
  };

  // Tab walks the editable cells in reading order and wraps to the next or previous row, inside the range when one is selected.
  const nextEditable = (from: GridCell, step: 1 | -1): GridCell => {
    const rowCount = sheet?.listRows().length ?? 0;
    const colCount = sheet?.listFields().length ?? 0;
    const bounds = sheet?.getBounds() ?? null;
    const ranged = bounds !== null && isRanged();
    const box = ranged
      ? bounds
      : { top: 0, left: 0, bottom: rowCount - 1, right: colCount - 1 };
    const width = box.right - box.left + 1;
    const size = width * (box.bottom - box.top + 1);
    const start = (from.row - box.top) * width + (from.col - box.left);
    for (let moved = 1; moved <= size; moved++) {
      const at = start + moved * step;
      if (!ranged && (at < 0 || at >= size)) {
        break;
      }
      const wrapped = ((at % size) + size) % size;
      const cell = {
        row: box.top + Math.floor(wrapped / width),
        col: box.left + (wrapped % width),
      };
      if (isCellEditable(cell)) {
        return cell;
      }
    }
    return from;
  };

  const moveBy = (from: GridCell, [rowStep, colStep]: [number, number]) => {
    const rowCount = sheet?.listRows().length ?? 0;
    const colCount = sheet?.listFields().length ?? 0;
    return {
      row: Math.min(Math.max(from.row + rowStep, 0), rowCount - 1),
      col: Math.min(Math.max(from.col + colStep, 0), colCount - 1),
    };
  };

  const startEdit = (
    cell: GridCell,
    start: PendingStart,
    event: Event,
    text?: string,
  ): boolean => {
    const ref = refOf(cell);
    if (!ref) {
      return false;
    }
    if (!isEditable(ref.fieldDef)) {
      refuse(ref, ref.fieldDef);
      return false;
    }
    clearNotice();
    pending = start;
    mode = start.mode;
    return (
      editor?.edit.start(toEditKey(ref.id, ref.field), {
        reason: text === undefined ? "edit-key" : "type",
        event,
        text,
      }) ?? false
    );
  };

  const endEdit = () => {
    if (readEditing() !== null) {
      editor?.edit.end("imperative");
    }
  };

  const clearCell = (cell: GridCell) => {
    const ref = refOf(cell);
    if (!ref) {
      return;
    }
    if (!isEditable(ref.fieldDef)) {
      refuse(ref, ref.fieldDef);
      return;
    }
    clearNotice();
    commitText(toEditKey(ref.id, ref.field), "");
  };

  const reveal = (cells: CellRef[]) => {
    const cell = cells.map(cellOf).find((found) => found !== null);
    if (cell) {
      sheet?.focusCell(cell);
    }
  };

  const getHeldReason = (): string | null =>
    resolveHeldReason(drafts.getSummary(), settings.editLimit, settings.text);

  const goToProblem = () => {
    const problems = drafts.listProblems();
    if (problems.length === 0) {
      return;
    }
    problemAt = (problemAt + 1) % problems.length;
    reveal([problems[problemAt]]);
  };

  const describeFailure = (problem: Problem): string => {
    const { messages, locale } = settings.text;
    return messages.editSaveFailed({
      reason: formatProblemMessage(messages, problem, locale),
    });
  };

  const save = async (stay = false): Promise<boolean> => {
    endEdit();
    const { messages, locale } = settings.text;
    const held = getHeldReason();
    if (session.get().saving) {
      return false;
    }
    if (held !== null) {
      deps.announce(held);
      problemAt = -1;
      goToProblem();
      return false;
    }
    const edits = drafts.listEdits();
    patch({ saving: true, failure: null, notice: null });
    try {
      const result = await source.saveEdits(edits);
      if (!result.saved) {
        drafts.markFailures(result.failures);
        for (const failure of result.failures) {
          if (failure.code === "conflict") {
            rows.patchRow(failure.id, {
              [failure.field]: failure.current ?? null,
            });
          }
        }
        patch({ saving: false });
        deps.announce(
          messages.editSaveRefused(
            countParams(drafts.getSummary().problems, locale),
          ),
        );
        problemAt = -1;
        goToProblem();
        return false;
      }
    } catch (error) {
      const failure = describeFailure(toProblem(error));
      patch({ saving: false, failure });
      deps.announce(failure);
      return false;
    }
    drafts.reset();
    const released = deps.release?.();
    patch({ saving: false });
    rows.refresh();
    deps.reloadSummaries();
    deps.announce(messages.editSaved(countParams(edits.length, locale)));
    await released;
    if (!stay) {
      query.setEdit(false);
    }
    return true;
  };

  const cancel = () => {
    if (session.get().saving) {
      return;
    }
    if (readEditing() !== null) {
      editor?.edit.cancel();
    }
    drafts.reset();
    patch({ notice: null, failure: null });
    const released = deps.release?.();
    if (released) {
      void released.then(() => query.setEdit(false));
      return;
    }
    query.setEdit(false);
  };

  const getActiveDraft = (): Draft | null => {
    const active = sheet?.getActive();
    const ref = active ? refOf(active) : null;
    return ref ? drafts.getDraft(ref.id, ref.field) : null;
  };

  const onSelectedKey = (event: KeyboardEvent, cell: GridCell): boolean => {
    if (isCommand(event, "s")) {
      event.preventDefault();
      void save();
      return true;
    }
    const redo =
      isCommand(event, "y") || (isCommand(event, "z") && event.shiftKey);
    if (redo) {
      event.preventDefault();
      reveal(drafts.redo());
      return true;
    }
    if (isCommand(event, "z")) {
      event.preventDefault();
      reveal(drafts.undo());
      return true;
    }
    if (event.key === "F6") {
      event.preventDefault();
      focusBar();
      return true;
    }
    if (event.key === "ContextMenu" || event.key === "F10") {
      return false;
    }
    if (!isPlainKey(event)) {
      return false;
    }
    switch (event.key) {
      case "Enter":
        event.preventDefault();
        if (!event.shiftKey) {
          startEdit(cell, { mode: "caret", caret: null }, event);
        }
        return true;
      case "F2":
        event.preventDefault();
        startEdit(cell, { mode: "caret", caret: null }, event);
        return true;
      case "Delete":
        event.preventDefault();
        clearCell(cell);
        return true;
      case "Backspace":
        event.preventDefault();
        startEdit(cell, { mode: "typing", caret: null }, event, "");
        return true;
      case "Tab":
        event.preventDefault();
        clearNotice();
        sheet?.focusCell(
          nextEditable(cell, event.shiftKey ? -1 : 1),
          isRanged(),
        );
        return true;
      case "Escape":
        event.preventDefault();
        clearNotice();
        return true;
    }
    if (event.key.length === 1) {
      event.preventDefault();
      startEdit(cell, { mode: "typing", caret: null }, event, event.key);
      return true;
    }
    clearNotice();
    return false;
  };

  const finishAndMove = (
    cell: GridCell,
    target: GridCell,
    keepRange = false,
  ) => {
    endEdit();
    focusCell(target, keepRange);
    if (target.row === cell.row && target.col === cell.col) {
      sheet?.getCellElement(cell)?.focus({ preventScroll: true });
    }
  };

  const onEditingKey = (event: KeyboardEvent, cell: GridCell): boolean => {
    if (isCommand(event, "s")) {
      event.preventDefault();
      endEdit();
      focusCell(cell);
      void save();
      return true;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      editor?.edit.cancel();
      sheet?.getCellElement(cell)?.focus({ preventScroll: true });
      return true;
    }
    if (event.key === "F2") {
      event.preventDefault();
      mode = mode === "typing" ? "caret" : "typing";
      if (input) {
        input.dataset.mode = mode;
      }
      return true;
    }
    if (event.key === "F6") {
      event.preventDefault();
      endEdit();
      focusBar();
      return true;
    }
    if (event.key === "Tab" && isPlainKey(event)) {
      event.preventDefault();
      finishAndMove(
        cell,
        nextEditable(cell, event.shiftKey ? -1 : 1),
        isRanged(),
      );
      return true;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (isPlainKey(event)) {
        finishAndMove(cell, moveBy(cell, event.shiftKey ? [-1, 0] : [1, 0]));
      }
      return true;
    }
    const arrow = ARROWS[event.key];
    if (arrow && mode === "typing" && isPlainKey(event)) {
      event.preventDefault();
      const flip = isRightToLeft(input) ? -1 : 1;
      const target = moveBy(cell, [arrow[0], arrow[1] * flip]);
      endEdit();
      if (event.shiftKey) {
        sheet?.getCellElement(cell)?.focus({ preventScroll: true });
        sheet?.selectRange(cell, target);
        return true;
      }
      focusCell(target);
      return true;
    }
    return true;
  };

  const guard = (change: GuardedChange): boolean => {
    if (applying) {
      return true;
    }
    endEdit();
    if (drafts.getSummary().changes === 0) {
      return true;
    }
    patch({ prompt: change });
    return false;
  };

  const applyHeld = (change: GuardedChange) => {
    applying = true;
    try {
      change.apply();
    } finally {
      applying = false;
    }
  };

  return {
    drafts,
    session,
    configure: (next) => {
      settings = next;
    },
    attachEditor: (next) => {
      editor = next;
      const stop = next.subscribe(editingChanged.emit);
      return () => {
        stop();
        editor = null;
      };
    },
    attachBar: (next) => {
      bar = next;
    },
    subscribeEditing: editingChanged.add,
    getEditingField: (rowId) => {
      const editing = readEditing();
      const prefix = toEditKey(rowId, "");
      return editing?.startsWith(prefix) ? editing.slice(prefix.length) : null;
    },
    connect: (next) => {
      stopSheet?.();
      sheet = next;
      stopSheet = next?.subscribe(active.emit) ?? null;
      active.emit();
    },
    subscribeActive: (listener) => {
      const stops = [
        active.add(listener),
        drafts.subscribe(listener),
        session.subscribe(listener),
      ];
      return () => stops.forEach((stop) => stop());
    },
    isActiveConflict: () => getActiveDraft()?.kind === "conflict",
    getTip: () => {
      const { notice } = session.get();
      if (notice) {
        return JSON.stringify([notice.id, notice.field, notice.reason]);
      }
      const draft = getActiveDraft();
      const field = draft ? getField(def, draft.field) : null;
      const plain = draft?.kind === "invalid" || draft?.kind === "refused";
      if (!draft || !field || !plain) {
        return null;
      }
      return JSON.stringify([
        draft.id,
        draft.field,
        describeDraft(settings.text, field, draft),
      ]);
    },
    getConflictTip: () => {
      const draft = getActiveDraft();
      const field = draft ? getField(def, draft.field) : null;
      if (!draft || !field || draft.kind !== "conflict") {
        return null;
      }
      return JSON.stringify([
        draft.id,
        draft.field,
        describeDraft(settings.text, field, draft),
      ]);
    },
    getCellElement: (ref) => {
      const cell = cellOf(ref);
      return cell ? (sheet?.getCellElement(cell) ?? null) : null;
    },
    keyOf,
    isEditable,
    readOnlyReason,
    readEditText,
    commitText,
    // While a save is in flight the cells take no keys: a draft made then would be dropped when the save lands.
    onCellKeyDown: (event, cell) => {
      if (session.get().saving) {
        event.preventDefault();
        return true;
      }
      return readEditing() === null
        ? onSelectedKey(event, cell)
        : onEditingKey(event, cell);
    },
    onCellDoubleClick: (event, cell) => {
      if (readEditing() !== null || session.get().saving) {
        return;
      }
      const caret = readCaretAt(event);
      if (startEdit(cell, { mode: "caret", caret }, event)) {
        event.preventDefault();
      }
    },
    bindInput: (el) => {
      input = el;
      el.dataset.mode = mode;
      const stop = editor?.edit.bindInput(el);
      const end = el.value.length;
      const at = Math.min(pending.caret ?? end, end);
      el.setSelectionRange(at, at);
      return () => {
        input = null;
        stop?.();
      };
    },
    endEdit,
    getHeldReason,
    save,
    cancel,
    goToProblem,
    getActiveDraft,
    keepMine: (cells) => drafts.keepMine(cells),
    takeTheirs: (cells) => drafts.takeTheirs(cells),
    focusGrid,
    guard,
    answerPrompt: async (answer) => {
      const change = session.get().prompt;
      if (!change) {
        return;
      }
      patch({ prompt: null });
      if (answer === "keep") {
        change.cancel();
        return;
      }
      if (answer === "discard") {
        drafts.reset();
        await deps.release?.();
        applyHeld(change);
        return;
      }
      const saved = drafts.getSummary().changes === 0 || (await save(true));
      if (saved) {
        applyHeld(change);
        return;
      }
      change.cancel();
    },
    holdLeave: (leave, stay = () => undefined) => {
      endEdit();
      if (drafts.getSummary().changes === 0) {
        return false;
      }
      patch({ prompt: { apply: leave, cancel: stay } });
      return true;
    },
  };
}

export function describeDraft(
  text: EditText,
  field: FieldDef,
  draft: Draft,
): string {
  const { messages, locale, currency } = text;
  if (draft.kind === "changed") {
    return messages.editChanged;
  }
  if (draft.kind === "conflict") {
    const value = formatCell(messages, field, draft.current, locale, currency);
    return value === ""
      ? messages.editConflictEmpty
      : messages.editConflict({ value });
  }
  return draft.problem
    ? formatProblemMessage(messages, draft.problem, locale)
    : "";
}
