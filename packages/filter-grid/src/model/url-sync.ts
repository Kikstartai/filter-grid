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
  navigate: (queryString: string) => boolean;
}

export function createUrlSync(
  query: QueryStore,
  write: UrlWriter,
  prefix = "",
): UrlSync {
  const { def, capabilities, defaultDisplay } = query;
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
      const state = readUrlState(def, capabilities, next, defaultDisplay);
      const target = encodeUrlState(def, capabilities, state, defaultDisplay);
      if (target === known) {
        return false;
      }
      known = target;
      if (target === encode(toStoreUrlValues(query, prefix))) {
        return false;
      }
      query.replace(
        state.query,
        state.display,
        "replace",
        state.edit,
        state.row,
      );
      return true;
    },
  };
}
