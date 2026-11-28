import { checkCellValue } from "../model/cell-check.ts";
import {
  sameCellValue,
  type CellEdit,
  type EditFailure,
} from "../model/edits.ts";
import type { BaseFieldDef, GridValue } from "../model/grid-def.ts";
import type { Problem } from "../model/problems.ts";
import { createEmitter, type Listener } from "../model/store.ts";

export type DraftKind = "changed" | "invalid" | "refused" | "conflict";

export interface CellRef {
  id: string;
  field: string;
}

export interface Draft extends CellRef {
  kind: DraftKind;
  value: GridValue;
  seen: GridValue;
  text: string | null;
  problem: Problem | null;
  current: GridValue;
}

export type RowDrafts = Readonly<Record<string, Draft>>;

export interface DraftSummary {
  changes: number;
  problems: number;
  invalid: number;
  conflicts: number;
  canUndo: boolean;
  canRedo: boolean;
}

interface DraftChange extends CellRef {
  before: Draft | null;
  after: Draft | null;
}

export interface DraftStore {
  getSummary: () => DraftSummary;
  getRow: (id: string) => RowDrafts | null;
  getDraft: (id: string, field: string) => Draft | null;
  subscribe: (listener: Listener) => () => void;
  setValue: (cell: CellRef, value: GridValue, seen: GridValue) => void;
  setInvalid: (
    cell: CellRef,
    text: string,
    problem: Problem,
    seen: GridValue,
  ) => void;
  remove: (cell: CellRef) => void;
  undo: () => CellRef[];
  redo: () => CellRef[];
  listEdits: () => CellEdit[];
  listDrafts: () => Draft[];
  listProblems: () => Draft[];
  markFailures: (failures: EditFailure[]) => void;
  keepMine: (cells?: CellRef[]) => void;
  takeTheirs: (cells?: CellRef[]) => void;
  reset: () => void;
}

const EMPTY_SUMMARY: DraftSummary = {
  changes: 0,
  problems: 0,
  invalid: 0,
  conflicts: 0,
  canUndo: false,
  canRedo: false,
};

export function createDraftStore(
  getField: (key: string) => BaseFieldDef | null,
): DraftStore {
  const emitter = createEmitter();
  let rows = new Map<string, RowDrafts>();
  let summary = EMPTY_SUMMARY;
  let listed: Draft[] = [];
  let past: DraftChange[][] = [];
  let future: DraftChange[][] = [];

  const read = ({ id, field }: CellRef): Draft | null =>
    rows.get(id)?.[field] ?? null;

  const listAll = (): Draft[] =>
    [...rows.values()].flatMap((row) => Object.values(row));

  const write = (changes: DraftChange[]) => {
    const next = new Map(rows);
    for (const { id, field, after } of changes) {
      const row = { ...(next.get(id) ?? {}) };
      if (after) {
        row[field] = after;
      } else {
        delete row[field];
      }
      if (Object.keys(row).length === 0) {
        next.delete(id);
      } else {
        next.set(id, row);
      }
    }
    rows = next;
  };

  const publish = () => {
    const all = listAll();
    listed = all;
    summary = {
      changes: all.length,
      problems: all.filter((draft) => draft.kind !== "changed").length,
      invalid: all.filter((draft) => draft.kind === "invalid").length,
      conflicts: all.filter((draft) => draft.kind === "conflict").length,
      canUndo: past.length > 0,
      canRedo: future.length > 0,
    };
    emitter.emit();
  };

  const commit = (changes: DraftChange[]) => {
    const real = changes.filter(
      (change) => change.before !== null || change.after !== null,
    );
    if (real.length === 0) {
      return;
    }
    write(real);
    past = [...past, real];
    future = [];
    publish();
  };

  // A conflict was seen at the value the cell now holds, so a new value over it is written against that one.
  const resolveSeen = (cell: CellRef, seen: GridValue): GridValue => {
    const draft = read(cell);
    if (!draft) {
      return seen;
    }
    return draft.kind === "conflict" ? draft.current : draft.seen;
  };

  const toDraft = (cell: CellRef, value: GridValue, seen: GridValue) => {
    const field = getField(cell.field);
    if (!field || sameCellValue(field, value, seen)) {
      return null;
    }
    const problem = checkCellValue(field, value);
    const draft: Draft = {
      id: cell.id,
      field: cell.field,
      kind: problem ? "invalid" : "changed",
      value,
      seen,
      text: null,
      problem,
      current: null,
    };
    return draft;
  };

  const step = (
    steps: DraftChange[][],
    pick: (change: DraftChange) => Draft | null,
  ): CellRef[] => {
    const changes = steps[steps.length - 1];
    if (!changes) {
      return [];
    }
    write(changes.map((change) => ({ ...change, after: pick(change) })));
    return changes.map(({ id, field }) => ({ id, field }));
  };

  const resolve = (
    cells: CellRef[] | undefined,
    settle: (draft: Draft) => Draft | null,
  ) => {
    const targets = (cells?.map(read) ?? listAll()).filter(
      (draft): draft is Draft => draft?.kind === "conflict",
    );
    commit(
      targets.map((draft) => ({
        id: draft.id,
        field: draft.field,
        before: draft,
        after: settle(draft),
      })),
    );
  };

  return {
    getSummary: () => summary,
    getRow: (id) => rows.get(id) ?? null,
    getDraft: (id, field) => read({ id, field }),
    subscribe: emitter.add,
    setValue: (cell, value, seen) => {
      const before = read(cell);
      const after = toDraft(cell, value, resolveSeen(cell, seen));
      commit([{ ...cell, before, after }]);
    },
    setInvalid: (cell, text, problem, seen) => {
      const before = read(cell);
      const after: Draft = {
        id: cell.id,
        field: cell.field,
        kind: "invalid",
        value: null,
        seen: resolveSeen(cell, seen),
        text,
        problem,
        current: null,
      };
      commit([{ ...cell, before, after }]);
    },
    remove: (cell) => commit([{ ...cell, before: read(cell), after: null }]),
    undo: () => {
      const cells = step(past, (change) => change.before);
      if (cells.length > 0) {
        future = [...future, past[past.length - 1]];
        past = past.slice(0, -1);
        publish();
      }
      return cells;
    },
    redo: () => {
      const cells = step(future, (change) => change.after);
      if (cells.length > 0) {
        past = [...past, future[future.length - 1]];
        future = future.slice(0, -1);
        publish();
      }
      return cells;
    },
    listEdits: () =>
      listAll().map(({ id, field, value, seen }) => ({
        id,
        field,
        value,
        seen,
      })),
    listDrafts: () => listed,
    listProblems: () => listAll().filter((draft) => draft.kind !== "changed"),
    markFailures: (failures) => {
      const changes = failures.flatMap((failure): DraftChange[] => {
        const before = read(failure);
        if (!before) {
          return [];
        }
        const conflict = failure.code === "conflict";
        const after: Draft = {
          ...before,
          kind: conflict ? "conflict" : "refused",
          problem: { code: failure.code, params: failure.params },
          current: conflict ? (failure.current ?? null) : null,
        };
        return [{ id: before.id, field: before.field, before, after }];
      });
      if (changes.length > 0) {
        write(changes);
        publish();
      }
    },
    keepMine: (cells) =>
      resolve(cells, (draft) => {
        const field = getField(draft.field);
        if (!field || sameCellValue(field, draft.value, draft.current)) {
          return null;
        }
        return {
          ...draft,
          kind: "changed",
          seen: draft.current,
          problem: null,
          current: null,
        };
      }),
    takeTheirs: (cells) => resolve(cells, () => null),
    reset: () => {
      rows = new Map();
      past = [];
      future = [];
      summary = EMPTY_SUMMARY;
      listed = [];
      emitter.emit();
    },
  };
}
