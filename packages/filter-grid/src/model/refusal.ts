import type { BoardStore } from "./board.ts";
import type { QueryStore } from "./query-store.ts";
import type { RowStore } from "./row-store.ts";
import type { Listener } from "./store.ts";
import type { ViewSlot } from "./view-slot.ts";
import { VIEW_TYPES } from "./view-types.ts";

type BoardWatch = Pick<ViewSlot<BoardStore>, "get" | "watch">;

export interface RefusalStore {
  get: () => boolean;
  subscribe: (listener: Listener) => () => void;
}

function isRefused(
  query: QueryStore,
  rows: RowStore,
  board: BoardWatch,
): boolean {
  if (VIEW_TYPES[query.getViewType()].reads === "lanes") {
    return board.get()?.getState().problem != null;
  }
  return rows.getState().status === "error";
}

// The row and board stores are watched rather than subscribed, so reading a refusal never loads a page.
export function createRefusalStore(
  query: QueryStore,
  rows: RowStore,
  board: BoardWatch,
): RefusalStore {
  return {
    get: () => isRefused(query, rows, board),
    subscribe: (listener) => {
      let unwatchBoard = board.get()?.watch(listener) ?? null;
      const stopQuery = query.subscribe(listener);
      const stopRows = rows.watch(listener);
      const stopBoard = board.watch(() => {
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
