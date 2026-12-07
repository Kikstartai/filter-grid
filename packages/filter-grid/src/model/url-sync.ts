import type { HistoryWrite, QueryStore } from "./query-store.ts";

import {
  encodeUrlState,
  readUrlState,
  toQueryString,
  toStoreUrlValues,
  type UrlValues,
} from "./url-state.ts";

export type UrlWriter = (values: UrlValues, history: HistoryWrite) => void;

export interface UrlSync {
  start: () => () => void;
  navigate: (queryString: string) => void;
}

export function createUrlSync(
  query: QueryStore,
  write: UrlWriter,
  prefix = "",
): UrlSync {
  const { def, capabilities, defaultLayout } = query;
  const encode = (values: UrlValues) =>
    toQueryString(capabilities, values, prefix);
  let known = encode(toStoreUrlValues(query, prefix));
  const flush = () => {
    const values = toStoreUrlValues(query, prefix);
    const target = encode(values);
    if (target === known) {
      return;
    }
    known = target;
    write(values, query.getHistoryWrite());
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
      if (target !== encode(toStoreUrlValues(query, prefix))) {
        query.replace(
          state.query,
          state.layout,
          "replace",
          state.edit,
          state.row,
        );
      }
    },
  };
}
