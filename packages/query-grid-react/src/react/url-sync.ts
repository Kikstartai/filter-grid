import type { HistoryWrite, QueryStore } from "@kikstart/query-grid";

import {
  encodeStore,
  encodeUrlState,
  readStoreState,
  readUrlState,
  type UrlState,
} from "./url-state.ts";

const PENDING_WRITE_MS = 1000;

interface PendingWrite {
  queryString: string;
  at: number;
}

export type UrlWriter = (state: UrlState, history: HistoryWrite) => void;

export interface UrlSync {
  start: () => () => void;
  follow: (queryString: string) => void;
}

export function createUrlSync(
  query: QueryStore,
  queryString: string,
  write: UrlWriter,
  now: () => number = Date.now,
): UrlSync {
  let written = queryString;
  let pending: PendingWrite[] = [];
  return {
    start: () =>
      query.subscribe(() => {
        const target = encodeStore(query);
        if (target === written) {
          return;
        }
        written = target;
        pending.push({ queryString: target, at: now() });
        write(readStoreState(query), query.getHistoryWrite());
      }),
    follow: (next) => {
      const fresh = pending.filter(
        (item) => now() - item.at < PENDING_WRITE_MS,
      );
      const echoed = fresh.findIndex((item) => item.queryString === next);
      pending = echoed < 0 ? [] : fresh.slice(echoed + 1);
      if (echoed >= 0) {
        return;
      }
      const { capabilities } = query;
      const state = readUrlState(query.def, capabilities, next);
      const target = encodeUrlState(query.def, capabilities, state);
      written = target;
      if (target !== encodeStore(query)) {
        query.replace(state.query, state.view, "replace", state.edit === true);
      }
      if (target !== next) {
        write(state, "replace");
      }
    },
  };
}
