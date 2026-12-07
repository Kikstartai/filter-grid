import type { BoardStore } from "./board.ts";
import type { QueryStore } from "./query-store.ts";
import type { RowStore } from "./row-store.ts";
import type { Listener, Store } from "./store.ts";

export interface RefusalStore {
  get: () => boolean;
  subscribe: (listener: Listener) => () => void;
}

function isRefused(
  query: QueryStore,
  rows: RowStore,
  board: Store<BoardStore | null>,
): boolean {
  if (query.getLayout() === "board") {
    return board.get()?.getState().problem != null;
  }
  return rows.getState().status === "error";
}

// Whether the shown layout's rows were refused, which the summaries read to go blank: the board's from its own store, the table's and the list's from the row store, each only watched, so reading it never loads a page.
export function createRefusalStore(
  query: QueryStore,
  rows: RowStore,
  board: Store<BoardStore | null>,
): RefusalStore {
  return {
    get: () => isRefused(query, rows, board),
    subscribe: (listener) => {
      let unwatchBoard = board.get()?.watch(listener) ?? null;
      const stopQuery = query.subscribe(listener);
      const stopRows = rows.watch(listener);
      const stopBoard = board.subscribe(() => {
        unwatchBoard?.();
        unwatchBoard = board.get()?.watch(listener) ?? null;
        listener();
      });
      return () => {
        stopQuery();
        stopRows();
        stopBoard();
        unwatchBoard?.();
      };
    },
  };
}
