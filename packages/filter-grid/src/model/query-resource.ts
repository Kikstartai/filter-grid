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
import { createStore } from "./store.ts";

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
  let started = false;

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

  const reload = () => void load(fetch, options.keepResult ?? false);

  return {
    getState: store.get,
    subscribe: (listener) => {
      if (!started) {
        started = true;
        queryStore.subscribe(() => {
          if (!sameFilters(queryStore.getQuery(), store.get().query)) {
            reload();
          }
        });
        reload();
      }
      return store.subscribe(listener);
    },
    reload,
    refine: (run) => void load(run, true),
  };
}
