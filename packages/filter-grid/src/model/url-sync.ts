import type { HistoryWrite, QueryStore } from "./query-store.ts";

import {
  encodeStore,
  encodeUrlState,
  readStoreState,
  readUrlState,
  type UrlState,
} from "./url-state.ts";

export type UrlWriter = (state: UrlState, history: HistoryWrite) => void;

export interface UrlSync {
  start: () => () => void;
  navigate: (queryString: string) => void;
}

export function createUrlSync(query: QueryStore, write: UrlWriter): UrlSync {
  const { def, capabilities, defaultLayout } = query;
  let known = encodeStore(query);
  const flush = () => {
    const target = encodeStore(query);
    if (target === known) {
      return;
    }
    known = target;
    write(readStoreState(query), query.getHistoryWrite());
  };
  return {
    start: () => {
      flush();
      return query.subscribe(flush);
    },
    navigate: (next) => {
      const state = readUrlState(def, capabilities, next, defaultLayout);
      const target = encodeUrlState(def, capabilities, state, defaultLayout);
      if (target === known) {
        return;
      }
      known = target;
      if (target !== encodeStore(query)) {
        query.replace(state.query, state.layout, "replace", state.edit);
      }
    },
  };
}
