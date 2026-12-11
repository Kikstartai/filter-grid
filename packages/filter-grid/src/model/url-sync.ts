import type { HistoryWrite, QueryStore } from "./query-store.ts";

import { encodeStore, encodeUrlState, readUrlState } from "./url-state.ts";

export interface GridUrl {
  read: () => string;
  write: (query: string, history: HistoryWrite) => void;
  subscribe: (onChange: () => void) => () => void;
}

export interface UrlSync {
  start: () => () => void;
  navigate: (queryString: string) => boolean;
}

// An address holding none of the grid's keys stands for `emptyQuery`, so it means the same on load and on Back.
export function createUrlSync(
  query: QueryStore,
  url: GridUrl,
  emptyQuery = "",
): UrlSync {
  const { def, capabilities, defaultViewType } = query;
  let known = encodeStore(query);
  const flush = () => {
    const target = encodeStore(query);
    if (target === known) {
      return;
    }
    known = target;
    url.write(target, query.getHistoryWrite());
  };
  return {
    start: () => {
      flush();
      return query.subscribe(flush);
    },
    navigate: (next) => {
      const state = readUrlState(
        def,
        capabilities,
        next === "" ? emptyQuery : next,
        defaultViewType,
      );
      const target = encodeUrlState(def, capabilities, state, defaultViewType);
      if (target === known) {
        return false;
      }
      known = target;
      if (target === encodeStore(query)) {
        return false;
      }
      query.replace(
        state.query,
        state.viewType,
        "replace",
        state.edit,
        state.row,
      );
      return true;
    },
  };
}
