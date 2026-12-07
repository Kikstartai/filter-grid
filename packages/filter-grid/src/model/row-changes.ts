import type { BoardStore } from "./board.ts";
import type { DataSource } from "./data-source.ts";
import type { BaseGridDef, GridRow } from "./grid-def.ts";
import type { GroupStore } from "./groups.ts";
import type { QueryStore } from "./query-store.ts";
import { patchSavedRows, type RowStore } from "./row-store.ts";
import type { Store } from "./store.ts";
import { reloadSummaries, type SummaryStores } from "./summary-stores.ts";

export interface RowChangeStores extends SummaryStores {
  query: QueryStore;
  rows: RowStore;
  board: Store<BoardStore | null>;
  groups: Store<GroupStore | null>;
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
  const { query, rows, board, groups } = stores;
  // A grouped table and a board hold their own rows, so they read them again rather than patch them.
  const reloadLayout = () => {
    board.get()?.reload();
    groups.get()?.reload();
  };
  return {
    // Like every query action, a refresh does nothing while Edit mode is on, so it never reads the rows away from under drafts.
    refresh: () => {
      if (query.getEdit()) {
        return;
      }
      rows.reload();
      reloadLayout();
      reloadSummaries(stores);
    },
    patchRows: (saved) => {
      patchSavedRows(def, source, rows, saved);
      reloadLayout();
      reloadSummaries(stores);
    },
    removeRows: (keys) => {
      rows.removeRows(keys);
      reloadLayout();
      reloadSummaries(stores);
    },
  };
}
