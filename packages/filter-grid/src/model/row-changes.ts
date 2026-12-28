import type { BoardStore } from "./board.ts";
import type { DataSource } from "./data-source.ts";
import { readRowKey, type BaseGridDef, type GridRow } from "./grid-def.ts";
import type { GroupStore } from "./groups.ts";
import type { QueryStore } from "./query-store.ts";
import { patchSavedRows, type RowStore } from "./row-store.ts";
import type { SelectionStore } from "./selection.ts";
import { reloadSummaries, type SummaryStores } from "./summary-stores.ts";
import type { ViewSlot } from "./view-slot.ts";

export interface RowChangeStores extends SummaryStores {
  query: QueryStore;
  rows: RowStore;
  selection: SelectionStore;
  board: Pick<ViewSlot<BoardStore>, "get">;
  groups: Pick<ViewSlot<GroupStore>, "get">;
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
  const { query, rows, selection, board, groups } = stores;
  let deferred = false;

  const reload = () => {
    const selected = listHeldSelected();
    rows.reload();
    board.get()?.reload();
    groups.get()?.reload();
    reloadSummaries(stores);
    void rows.settled().then(() => clearUnread(selected));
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

  const listHeld = () =>
    rows.getState().rows.map((row) => readRowKey(def, row));

  const listHeldSelected = () => listHeld().filter(selection.isSelected);

  const clearUnheld = (selected: string[]) => {
    const held = new Set(listHeld());
    if (selected.some((id) => selection.isSelected(id) && !held.has(id))) {
      selection.clear();
    }
  };

  // A refresh reads the first page again, so a row ticked on a later one is no longer held. Everything matching stays the query it is, and the view ticks its rows again.
  const clearUnread = (selected: string[]) => {
    if (!board.get() && !groups.get() && !selection.get().allMatching) {
      clearUnheld(selected);
    }
  };

  // A saved row may hold only some fields, and one without a filtered field says nothing about whether it still matches.
  const leavesQuery = (row: GridRow) => {
    const current = query.getQuery();
    return (
      current.filters.every(({ field }) => field in row) &&
      !source.matchesRow(current, row)
    );
  };

  // A grouped table and a board hold their own rows, so they read them again rather than patch them, and keep their selection unless one of its rows is known to be gone.
  const change = (patch: () => void, listGone: () => string[]) => {
    if (board.get() || groups.get()) {
      reload();
      if (listGone().some((id) => selection.get().ids.includes(id))) {
        selection.clear();
      }
      return;
    }
    const selected = listHeldSelected();
    patch();
    clearUnheld(selected);
    reloadSummaries(stores);
  };

  return {
    refresh: () => unlessEditing(reload),
    patchRows: (saved) =>
      unlessEditing(() =>
        change(
          () => patchSavedRows(def, source, rows, saved),
          () => saved.filter(leavesQuery).map((row) => readRowKey(def, row)),
        ),
      ),
    removeRows: (keys) =>
      unlessEditing(() =>
        change(
          () => rows.removeRows(keys),
          () => keys,
        ),
      ),
  };
}
