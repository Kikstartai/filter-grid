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
  const canonical = (raw: string) =>
    encodeUrlState(
      query.def,
      query.capabilities,
      readUrlState(query.def, query.capabilities, raw),
    );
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
      const target = canonical(next);
      if (location !== null && target !== canonical(location)) {
        return;
      }
      const state = readUrlState(query.def, query.capabilities, next);
      known = target;
      query.replace(state.query, state.view, "replace", state.edit);
    },
  };
}
