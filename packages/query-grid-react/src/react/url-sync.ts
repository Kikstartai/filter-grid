import type { HistoryWrite, QueryStore } from "@kikstart/query-grid";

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
  navigate: (queryString: string, location: string | null) => void;
}

export function createUrlSync(
  query: QueryStore,
  queryString: string,
  write: UrlWriter,
): UrlSync {
  let known = queryString;
  return {
    start: () =>
      query.subscribe(() => {
        const target = encodeStore(query);
        if (target === known) {
          return;
        }
        known = target;
        write(readStoreState(query), query.getHistoryWrite());
      }),
    navigate: (next, location) => {
      if (next === encodeStore(query)) {
        known = next;
        return;
      }
      if (location !== null && next !== location) {
        return;
      }
      const { def, capabilities } = query;
      const state = readUrlState(def, capabilities, next);
      known = encodeUrlState(def, capabilities, state);
      query.replace(state.query, state.view, "replace", state.edit);
    },
  };
}
