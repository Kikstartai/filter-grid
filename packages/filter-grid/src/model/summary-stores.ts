import type {
  DataSource,
  SummaryIncludes,
  Summary,
  TotalResult,
} from "./data-source.ts";
import { sameFilters } from "./load.ts";
import {
  createQueryResource,
  type QueryResource,
  type ResourceState,
} from "./query-resource.ts";
import type { QueryState } from "./query-state.ts";
import type { QueryStore } from "./query-store.ts";
import type { RowStore } from "./row-store.ts";

export type CountState = ResourceState<number | null>;
export type TotalState = ResourceState<TotalResult[]>;

export type CountStore = QueryResource<number | null>;

export type TotalStore = QueryResource<TotalResult[]>;

export interface SummaryStores {
  count: CountStore;
  total: TotalStore;
  invalidate: () => void;
}

interface SummaryRead {
  query: QueryState;
  includes: SummaryIncludes;
  epoch: number;
  answer: Promise<Summary>;
  controller: AbortController | null;
  readers: number;
  settled: boolean;
}

function isWaiting<R>(resource: QueryResource<R>, query: QueryState): boolean {
  const state = resource.getState();
  return state.status === "loading" && sameFilters(state.query, query);
}

const INCLUDE_FLAG = {
  count: "includeCount",
  totals: "includeTotals",
} as const;

function resolveCarried(
  includes: SummaryIncludes,
  summary: Summary,
): SummaryIncludes {
  return {
    includeCount: includes.includeCount === true && summary.count !== undefined,
    includeTotals:
      includes.includeTotals === true && summary.totals !== undefined,
  };
}

// The first page carries the count and totals the shown summaries wait for, so a change of filters is one request; a summary the page did not carry, or one read again after a write, asks on its own, both parts in one request.
export function createSummaryStores(
  store: QueryStore,
  source: DataSource,
  rows: RowStore | null,
): SummaryStores {
  let epoch = 0;
  let last: SummaryRead | null = null;
  const stores: Partial<Pick<SummaryStores, "count" | "total">> = {};
  const waiting = (query: QueryState): SummaryIncludes => ({
    includeCount: stores.count ? isWaiting(stores.count, query) : false,
    includeTotals: stores.total ? isWaiting(stores.total, query) : false,
  });
  const forget = (read: SummaryRead) => {
    if (last === read) {
      last = null;
    }
  };
  const ask = (query: QueryState, includes: SummaryIncludes): SummaryRead => {
    const controller = new AbortController();
    return {
      query,
      includes,
      epoch,
      answer: source.getSummary(query, includes, controller.signal),
      controller,
      readers: 0,
      settled: false,
    };
  };
  // One request may answer both summaries, so it is aborted only once every summary waiting on it has stopped waiting.
  const join = (read: SummaryRead, signal: AbortSignal) => {
    if (read.settled) {
      return;
    }
    read.readers += 1;
    const leave = () => {
      read.readers -= 1;
      if (read.readers === 0 && !read.settled) {
        forget(read);
        read.controller?.abort();
      }
    };
    if (signal.aborted) {
      leave();
      return;
    }
    signal.addEventListener("abort", leave, { once: true });
  };
  const read = async <K extends keyof Summary>(
    part: K,
    query: QueryState,
    signal: AbortSignal,
  ): Promise<Summary[K]> => {
    const held =
      last !== null &&
      last.epoch === epoch &&
      sameFilters(last.query, query) &&
      last.includes[INCLUDE_FLAG[part]] === true;
    if (!held) {
      last = ask(query, { ...waiting(query), [INCLUDE_FLAG[part]]: true });
    }
    const current = last as SummaryRead;
    join(current, signal);
    try {
      return (await current.answer)[part];
    } catch (error) {
      forget(current);
      throw error;
    } finally {
      current.settled = true;
    }
  };
  rows?.carrySummaries({
    ask: (query) => ({ includes: waiting(query), epoch }),
    take: (query, asked, answer) => {
      const carried = resolveCarried(asked.includes, answer);
      if (
        asked.epoch !== epoch ||
        (!carried.includeCount && !carried.includeTotals)
      ) {
        return;
      }
      last = {
        query,
        includes: carried,
        epoch,
        answer: Promise.resolve(answer),
        controller: null,
        readers: 0,
        settled: true,
      };
    },
  });
  const after = rows ? rows.settled : undefined;
  stores.count = createQueryResource<number | null>(
    store,
    async (query, signal) => (await read("count", query, signal)) ?? null,
    { initial: null, after },
  );
  stores.total = createQueryResource<TotalResult[]>(
    store,
    async (query, signal) => (await read("totals", query, signal)) ?? [],
    { initial: [], after },
  );
  return {
    count: stores.count,
    total: stores.total,
    invalidate: () => {
      epoch += 1;
    },
  };
}

export function reloadSummaries({
  count,
  total,
  invalidate,
}: SummaryStores): void {
  invalidate();
  count.reload();
  total.reload();
}
