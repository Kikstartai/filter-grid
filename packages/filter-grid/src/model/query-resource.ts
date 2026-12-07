import type { Listener } from "./store.ts";
import type { QueryState } from "./query-state.ts";
import {
  createAbortable,
  isAbort,
  sameFilters,
  type LoadStatus,
} from "./load.ts";
import { toProblem, type Problem } from "./problems.ts";
import type { QueryStore } from "./query-store.ts";
import { createStore, subscribeOnDemand } from "./store.ts";

export interface ResourceState<R> {
  query: QueryState;
  result: R;
  status: LoadStatus;
  error: Problem | null;
  loaded: boolean;
}

type ResourceFetch<R> = (query: QueryState, signal: AbortSignal) => Promise<R>;

export type ResourceGate = () => Promise<boolean>;

interface ResourceOptions<R> {
  initial: R;
  keepResult?: boolean;
  after?: ResourceGate;
}

export interface QueryResource<R> {
  getState: () => ResourceState<R>;
  subscribe: (listener: Listener) => () => void;
  reload: () => void;
  refine: (fetch: ResourceFetch<R>) => void;
}

export function createQueryResource<R>(
  queryStore: QueryStore,
  fetch: ResourceFetch<R>,
  options: ResourceOptions<R>,
): QueryResource<R> {
  const store = createStore<ResourceState<R>>({
    query: queryStore.getQuery(),
    result: options.initial,
    status: "idle",
    error: null,
    loaded: false,
  });
  const begin = createAbortable();
  let following = false;
  let stale = false;

  const load = async (run: ResourceFetch<R>, keepResult: boolean) => {
    const controller = begin();
    const query = queryStore.getQuery();
    store.set({
      ...store.get(),
      query,
      result: keepResult ? store.get().result : options.initial,
      status: "loading",
      error: null,
    });
    try {
      // A summary reads every matching row; asked beside the first page it would slow the rows the user is waiting for.
      const answered = (await options.after?.()) ?? true;
      if (controller.signal.aborted) {
        return;
      }
      if (!answered) {
        store.set({
          ...store.get(),
          result: options.initial,
          status: "idle",
          loaded: false,
        });
        return;
      }
      const result = await run(query, controller.signal);
      if (!controller.signal.aborted) {
        store.set({ ...store.get(), result, status: "idle", loaded: true });
      }
    } catch (error) {
      if (!controller.signal.aborted && !isAbort(error)) {
        store.set({
          ...store.get(),
          status: "error",
          error: toProblem(error),
        });
      }
    }
  };

  const reload = () => {
    if (!following) {
      stale = true;
      return;
    }
    stale = false;
    void load(fetch, options.keepResult ?? false);
  };

  const follow = () => {
    if (!sameFilters(queryStore.getQuery(), store.get().query)) {
      reload();
    }
  };

  // A resource read again finds its answer where the query has not moved, and asks again where it has, or where the last reader left it mid-way.
  const start = () => {
    following = true;
    const stopFollowing = queryStore.subscribe(follow);
    if (!store.get().loaded || stale) {
      reload();
    } else {
      follow();
    }
    return () => {
      stopFollowing();
      following = false;
      if (store.get().status === "loading") {
        begin();
        stale = true;
        store.set({ ...store.get(), status: "idle" });
      }
    };
  };

  return {
    getState: store.get,
    subscribe: subscribeOnDemand(store.subscribe, start),
    reload,
    refine: (run) => {
      if (following) {
        void load(run, true);
      }
    },
  };
}
