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

  // Another view may have ticked rows these never held, so only the ones held here can be dropped here.
  const listHeldSelected = () => listHeld().filter(selection.isSelected);

  const clearUnheld = (selected: string[]) => {
    const held = new Set(listHeld());
    if (selected.some((id) => !held.has(id))) {
      selection.clear();
    }
  };

  // A refresh reads the first page again, so a row ticked on a later one is no longer held. Everything matching stays the query it is, and the view ticks its rows again.
  const clearUnread = (selected: string[]) => {
    if (!board.get() && !groups.get() && !selection.get().allMatching) {
      clearUnheld(selected);
    }
  };

  // Only another view may have ticked these, so no reload of the rows here would find them gone: they go at once, in Edit mode too.
  const clearPicked = (keys: string[]) => {
    if (selection.get().ids.some((id) => keys.includes(id))) {
      selection.clear();
    }
  };

  // A grouped table and a board hold their own rows, so they read them again rather than patch them.
  const change = (patch: () => void) => {
    if (board.get() || groups.get()) {
      reload();
      return;
    }
    const selected = listHeldSelected();
    patch();
    clearUnheld(selected);
    reloadSummaries(stores);
  };

  return {
    refresh: () => unlessEditing(reload),
    patchRows: (saved) => {
      // A flat view drops its own rows through the patch; a board and groups only read theirs again.
      const held = new Set(board.get() || groups.get() ? [] : listHeld());
      const left = saved
        .filter((row) => !source.matchesRow(query.getQuery(), row))
        .map((row) => readRowKey(def, row));
      clearPicked(left.filter((key) => !held.has(key)));
      unlessEditing(() =>
        change(() => patchSavedRows(def, source, rows, saved)),
      );
    },
    removeRows: (keys) => {
      clearPicked(keys);
      unlessEditing(() => change(() => rows.removeRows(keys)));
    },
  };
}
