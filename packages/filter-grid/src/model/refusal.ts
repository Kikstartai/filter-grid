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
  if (query.getDisplay() === "board") {
    return board.get()?.getState().problem != null;
  }
  return rows.getState().status === "error";
}

// The row and board stores are watched rather than subscribed, so reading a refusal never loads a page.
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
