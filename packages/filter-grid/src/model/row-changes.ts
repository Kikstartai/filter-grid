import type { BoardStore } from "./board.ts";
import type { DataSource } from "./data-source.ts";
import { readRowKey, type BaseGridDef, type GridRow } from "./grid-def.ts";
import type { GroupStore } from "./groups.ts";
import type { OpenRowStore } from "./open-row.ts";
import type { QueryStore } from "./query-store.ts";
import { patchSavedRows, type RowStore } from "./row-store.ts";
import type { SelectionStore } from "./selection.ts";
import type { Store } from "./store.ts";
import { reloadSummaries, type SummaryStores } from "./summary-stores.ts";

export interface RowChangeStores extends SummaryStores {
  query: QueryStore;
  rows: RowStore;
  selection: SelectionStore;
  board: Store<BoardStore | null>;
  groups: Store<GroupStore | null>;
  openRow: OpenRowStore;
}

export interface RowChangeActions {
  refresh: () => void;
  patchRows: (rows: GridRow[]) => void;
  removeRows: (keys: string[]) => void;
}

export function createRowChangeActions(
  def: BaseGridDef,
  source: DataSource,
  stores: RowChangeStores,
): RowChangeActions {
  const { query, rows, selection, board, groups, openRow } = stores;
  let deferred = false;

  const reload = () => {
    rows.reload();
    board.get()?.reload();
    groups.get()?.reload();
    openRow.refresh();
    reloadSummaries(stores);
  };

  // A change during Edit mode would read rows away from under drafts, or strand a removed row's drafts, so it waits and refreshes once Edit mode ends.
  const unlessEditing = (change: () => void) => {
    if (query.getEdit()) {
      deferred = true;
      return;
    }
    change();
  };
  query.subscribe(() => {
    if (deferred && !query.getEdit()) {
      deferred = false;
      reload();
    }
  });

  const clearUnheld = () => {
    const { ids } = selection.get();
    if (ids.length === 0) {
      return;
    }
    const held = new Set(
      rows.getState().rows.map((row) => readRowKey(def, row)),
    );
    if (ids.some((id) => !held.has(id))) {
      selection.clear();
    }
  };

  // A grouped table and a board hold their own rows, so they read them again rather than patch them.
  const change = (patch: () => void) => {
    if (board.get() || groups.get()) {
      reload();
      return;
    }
    patch();
    clearUnheld();
    reloadSummaries(stores);
  };

  return {
    refresh: () => unlessEditing(reload),
    patchRows: (saved) =>
      unlessEditing(() =>
        change(() => {
          patchSavedRows(def, source, rows, saved);
          openRow.patch(saved);
        }),
      ),
    removeRows: (keys) =>
      unlessEditing(() => change(() => rows.removeRows(keys))),
  };
}
