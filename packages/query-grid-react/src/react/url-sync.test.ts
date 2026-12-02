import { describe, expect, test } from "bun:test";

import {
  createQueryStore,
  defaultQuery,
  type Filter,
  initialAvailabilityContext,
  type HistoryWrite,
  type QueryAction,
  type QueryStore,
} from "@kikstart/query-grid";
import { createMemorySource } from "@kikstart/query-grid/memory";

import { TEST_GRID_DEF } from "../components/fields.fixture.ts";
import { encodeStore, encodeUrlState, type UrlState } from "./url-state.ts";
import { createUrlSync } from "./url-sync.ts";

const DEF = TEST_GRID_DEF;

function statusFilter(values: string[]): Filter {
  return { field: "status", op: "any_of", values };
}

function setStatus(values: string[]): QueryAction {
  return { type: "setFilter", filter: statusFilter(values) };
}

interface Written {
  queryString: string;
  history: HistoryWrite;
}

interface Harness {
  store: QueryStore;
  written: Written[];
  clock: { now: number };
  sync: ReturnType<typeof createUrlSync>;
}

function createHarness(): Harness {
  const source = createMemorySource(DEF, []);
  const store = createQueryStore(DEF, source.capabilities, defaultQuery(DEF));
  const written: Written[] = [];
  const clock = { now: 0 };
  const sync = createUrlSync(
    store,
    encodeStore(store),
    (state: UrlState, history) =>
      written.push({
        queryString: encodeUrlState(DEF, source.capabilities, state),
        history,
      }),
    () => clock.now,
  );
  sync.start();
  return { store, written, clock, sync };
}

describe("createUrlSync", () => {
  test("a discrete change is written once, as a push", () => {
    const { store, written } = createHarness();
    store.dispatch(
      setStatus(["open"]),
      initialAvailabilityContext(store.capabilities),
    );
    expect(written).toEqual([
      { queryString: "f.status.any_of=open", history: "push" },
    ]);
  });

  test("the search is written as a replace", () => {
    const { store, written } = createHarness();
    store.dispatch(
      { type: "setSearch", value: "acme" },
      initialAvailabilityContext(store.capabilities),
    );
    expect(written.map((item) => item.history)).toEqual(["replace"]);
  });

  test("the URL catching up with two fast writes does not pull the store back", () => {
    const { store, written, sync } = createHarness();
    store.dispatch(
      setStatus(["open"]),
      initialAvailabilityContext(store.capabilities),
    );
    store.dispatch(
      setStatus(["open", "done"]),
      initialAvailabilityContext(store.capabilities),
    );
    sync.follow(written[0].queryString);
    expect(store.getQuery().filters).toEqual([statusFilter(["open", "done"])]);
    sync.follow(written[1].queryString);
    expect(store.getQuery().filters).toEqual([statusFilter(["open", "done"])]);
    expect(written).toHaveLength(2);
  });

  test("Back to an earlier URL is followed by the store and not written again", () => {
    const { store, written, sync } = createHarness();
    store.dispatch(
      setStatus(["open"]),
      initialAvailabilityContext(store.capabilities),
    );
    sync.follow(written[0].queryString);
    sync.follow("");
    expect(store.getQuery().filters).toEqual([]);
    expect(written).toHaveLength(1);
  });

  test("an echo older than the guard window is followed as a navigation", () => {
    const { store, written, clock, sync } = createHarness();
    store.dispatch(
      setStatus(["open"]),
      initialAvailabilityContext(store.capabilities),
    );
    store.dispatch(
      { type: "removeFilter", field: "status" },
      initialAvailabilityContext(store.capabilities),
    );
    clock.now = 5000;
    sync.follow(written[0].queryString);
    expect(store.getQuery().filters).toEqual([statusFilter(["open"])]);
  });

  test("a URL the def cannot hold is rewritten to what the store took from it", () => {
    const { store, written, sync } = createHarness();
    sync.follow("f.nope=1&view=sideways");
    expect(store.getQuery()).toEqual(defaultQuery(DEF));
    expect(written).toEqual([{ queryString: "", history: "replace" }]);
  });
});
