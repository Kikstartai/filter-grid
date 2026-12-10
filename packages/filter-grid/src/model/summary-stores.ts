import type {
  DataSource,
  RowsWant,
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
  want: RowsWant;
  epoch: number;
  answer: Promise<Summary>;
}

function isWaiting<R>(resource: QueryResource<R>, query: QueryState): boolean {
  const state = resource.getState();
  return state.status === "loading" && sameFilters(state.query, query);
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
  const waiting = (query: QueryState): RowsWant => ({
    count: stores.count ? isWaiting(stores.count, query) : false,
    totals: stores.total ? isWaiting(stores.total, query) : false,
  });
  const read = async <K extends keyof Summary>(
    part: K,
    query: QueryState,
  ): Promise<Summary[K]> => {
    const asked = part === "count" ? "count" : "totals";
    const held =
      last !== null &&
      last.epoch === epoch &&
      sameFilters(last.query, query) &&
      last.want[asked] === true;
    if (!held) {
      const want = { ...waiting(query), [asked]: true };
      last = {
        query,
        want,
        epoch,
        answer: source.fetchSummary(query, want, new AbortController().signal),
      };
    }
    return (await (last as SummaryRead).answer)[part];
  };
  rows?.carrySummaries({
    want: waiting,
    take: (query, want, answer) => {
      last = { query, want, epoch, answer: Promise.resolve(answer) };
    },
  });
  const after = rows ? rows.settled : undefined;
  stores.count = createQueryResource<number | null>(
    store,
    async (query) => (await read("count", query)) ?? null,
    { initial: null, after },
  );
  stores.total = createQueryResource<TotalResult[]>(
    store,
    async (query) => (await read("totals", query)) ?? [],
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
