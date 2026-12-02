import { describe, expect, test } from "bun:test";

import {
  createQueryStore,
  defaultQuery,
  type Filter,
  type HistoryWrite,
  type QueryAction,
  type QueryStore,
} from "@kikstart/filter-grid";
import { createMemorySource } from "@kikstart/filter-grid/memory";

import { TEST_GRID_DEF } from "../components/fields.fixture.ts";
import { encodeUrlState, type UrlState } from "./url-state.ts";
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
  replaced: () => number;
  sync: ReturnType<typeof createUrlSync>;
}

function createHarness(edit = false): Harness {
  const source = createMemorySource(DEF, []);
  const store = createQueryStore(
    DEF,
    source.capabilities,
    defaultQuery(DEF),
    "table",
    edit,
  );
  const written: Written[] = [];
  let replaces = 0;
  const replace = store.replace;
  store.replace = (...args) => {
    replaces += 1;
    replace(...args);
  };
  const sync = createUrlSync(store, (state: UrlState, history) =>
    written.push({
      queryString: encodeUrlState(DEF, source.capabilities, state),
      history,
    }),
  );
  sync.start();
  return { store, written, replaced: () => replaces, sync };
}

describe("createUrlSync", () => {
  test("each store change is written once, a discrete one as a push", () => {
    const { store, written } = createHarness();
    store.dispatch(setStatus(["open"]));
    store.dispatch(setStatus(["open", "done"]));
    expect(written).toEqual([
      { queryString: "f.status.any_of=open", history: "push" },
      {
        queryString: "f.status.any_of=open&f.status.any_of=done",
        history: "push",
      },
    ]);
  });

  test("the search is written as a replace", () => {
    const { store, written } = createHarness();
    store.dispatch({ type: "setSearch", value: "acme" });
    expect(written.map((item) => item.history)).toEqual(["replace"]);
  });

  test("the URL catching up with the store is an echo: nothing is replaced or written", () => {
    const { store, written, replaced, sync } = createHarness();
    store.dispatch(setStatus(["open"]));
    sync.navigate(written[0].queryString, () => written[0].queryString);
    expect(replaced()).toBe(0);
    expect(written).toHaveLength(1);
  });

  test("a torn value, which the real URL does not hold, is skipped", () => {
    const { store, replaced, sync } = createHarness();
    store.dispatch(setStatus(["open"]));
    sync.navigate("f.status.any_of=open&q=stale", () => "");
    expect(replaced()).toBe(0);
    expect(store.getQuery().filters).toEqual([statusFilter(["open"])]);
  });

  test("a navigation the real URL holds dispatches exactly one replace and writes nothing", () => {
    const { store, written, replaced, sync } = createHarness();
    store.dispatch(setStatus(["open"]));
    sync.navigate("", () => "");
    expect(replaced()).toBe(1);
    expect(store.getQuery().filters).toEqual([]);
    expect(written).toHaveLength(1);
  });

  test("a real URL that repeats a single-value key still matches the value nuqs reads from it", () => {
    const { store, replaced, sync } = createHarness();
    sync.navigate("q=apple", () => "q=apple&q=pear");
    expect(replaced()).toBe(1);
    expect(store.getQuery().search).toBe("apple");
  });

  test("a URL the def cannot hold seeds the store and is not rewritten", () => {
    const { store, written, sync } = createHarness();
    store.dispatch(setStatus(["open"]));
    sync.navigate("f.nope=1&layout=sideways", () => "f.nope=1&layout=sideways");
    expect(store.getQuery()).toEqual(defaultQuery(DEF));
    expect(written).toHaveLength(1);
  });

  test("a navigation out of Edit mode lands although the query is locked", () => {
    const { store, written, sync } = createHarness(true);
    store.dispatch(setStatus(["open"]));
    expect(written).toHaveLength(0);
    sync.navigate("f.status.any_of=open", () => "f.status.any_of=open");
    expect(store.getEdit()).toBe(false);
    expect(store.getQuery().filters).toEqual([statusFilter(["open"])]);
    expect(written).toHaveLength(0);
  });

  test("without a real URL, as on the static provider, the given value is followed", () => {
    const { store, replaced, sync } = createHarness();
    sync.navigate("f.status.any_of=done", () => "f.status.any_of=done");
    expect(replaced()).toBe(1);
    expect(store.getQuery().filters).toEqual([statusFilter(["done"])]);
  });
});
