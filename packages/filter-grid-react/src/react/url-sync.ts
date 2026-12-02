import type { HistoryWrite, QueryStore } from "@kikstart/filter-grid";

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
  navigate: (queryString: string, readLocation: () => string) => void;
}

export function createUrlSync(query: QueryStore, write: UrlWriter): UrlSync {
  const { def, capabilities } = query;
  const canonical = (raw: string) =>
    encodeUrlState(def, capabilities, readUrlState(def, capabilities, raw));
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
    navigate: (next, readLocation) => {
      if (next === known) {
        return;
      }
      const state = readUrlState(def, capabilities, next);
      const target = encodeUrlState(def, capabilities, state);
      const location = readLocation();
      if (location !== next && target !== canonical(location)) {
        return;
      }
      known = target;
      if (target !== encodeStore(query)) {
        query.replace(state.query, state.layout, "replace", state.edit);
      }
    },
  };
}
