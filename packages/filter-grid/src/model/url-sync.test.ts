import { describe, expect, test } from "bun:test";

import {
  createQueryStore,
  type HistoryWrite,
  type QueryStore,
} from "./query-store.ts";
import { defaultQuery, type QueryAction } from "./query-actions.ts";
import type { Filter } from "./query-state.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";

import { TEST_GRID_DEF } from "./fields.fixture.ts";
import { encodeView, toQueryString, type UrlValues } from "./url-state.ts";
import { createUrlSync } from "./url-sync.ts";

const DEF = TEST_GRID_DEF;

function statusFilter(values: string[]): Filter {
  return { field: "status", op: "in", values };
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
  const source = createMemoryDataSource(DEF, []);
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
  const sync = createUrlSync(store, (values: UrlValues, history) =>
    written.push({
      queryString: toQueryString(source.capabilities, values),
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
      { queryString: "f.status.in=open", history: "push" },
      {
        queryString: "f.status.in=open&f.status.in=done",
        history: "push",
      },
    ]);
  });

  test("a typing run writes the search as one push, then replaces it", () => {
    const { store, written } = createHarness();
    store.dispatch({ type: "setSearch", value: "acm" });
    store.dispatch({ type: "setSearch", value: "acme" });
    expect(written.map((item) => item.history)).toEqual(["push", "replace"]);
  });

  test("the echo of its own write keeps a typing run going, and a navigation to another query ends it", () => {
    const { store, written, sync } = createHarness();
    store.dispatch({ type: "setSearch", value: "acm" });
    sync.navigate(written[0].queryString);
    store.dispatch({ type: "setSearch", value: "acme" });
    sync.navigate("");
    store.dispatch({ type: "setSearch", value: "lerato" });
    expect(written.map((item) => item.history)).toEqual([
      "push",
      "replace",
      "push",
    ]);
  });

  test("the URL catching up with the store is an echo: nothing is replaced or written", () => {
    const { store, written, replaced, sync } = createHarness();
    store.dispatch(setStatus(["open"]));
    sync.navigate(written[0].queryString);
    expect(replaced()).toBe(0);
    expect(written).toHaveLength(1);
  });

  test("a navigation dispatches exactly one replace and writes nothing", () => {
    const { store, written, replaced, sync } = createHarness();
    store.dispatch(setStatus(["open"]));
    sync.navigate("");
    expect(replaced()).toBe(1);
    expect(store.getQuery().filters).toEqual([]);
    expect(written).toHaveLength(1);
  });

  test("a URL that repeats a single-value key is read by its first value", () => {
    const { store, replaced, sync } = createHarness();
    sync.navigate("q=apple&q=pear");
    expect(replaced()).toBe(1);
    expect(store.getQuery().search).toBe("apple");
  });

  test("a URL the def cannot hold seeds the store and is not rewritten", () => {
    const { store, written, sync } = createHarness();
    store.dispatch(setStatus(["open"]));
    sync.navigate("f.nope=1&layout=sideways");
    expect(store.getQuery()).toEqual(defaultQuery(DEF));
    expect(written).toHaveLength(1);
  });

  test("a navigation out of Edit mode lands although the query is locked", () => {
    const { store, written, sync } = createHarness(true);
    store.dispatch(setStatus(["open"]));
    expect(written).toHaveLength(0);
    sync.navigate("f.status.in=open");
    expect(store.getEdit()).toBe(false);
    expect(store.getQuery().filters).toEqual([statusFilter(["open"])]);
    expect(written).toHaveLength(0);
  });

  test("on the static provider, the given value is followed", () => {
    const { store, replaced, sync } = createHarness();
    sync.navigate("f.status.in=done");
    expect(replaced()).toBe(1);
    expect(store.getQuery().filters).toEqual([statusFilter(["done"])]);
  });
});

describe("the open row in the URL", () => {
  test("opening pushes row, following replaces it and closing pushes its removal", () => {
    const { store, written } = createHarness();
    store.setOpenRow("7");
    store.setOpenRow("8", "replace");
    store.setOpenRow(null);
    expect(written).toEqual([
      { queryString: "row=7", history: "push" },
      { queryString: "row=8", history: "replace" },
      { queryString: "", history: "push" },
    ]);
  });

  test("a navigation enters the open row, and Back to no row closes it", () => {
    const { store, sync } = createHarness();
    sync.navigate("row=7");
    expect(store.getOpenRow()).toBe("7");
    sync.navigate("");
    expect(store.getOpenRow()).toBeNull();
  });

  test("the open row stays through a filter change and is never part of a saved view", () => {
    const { store } = createHarness();
    store.setOpenRow("7");
    store.dispatch(setStatus(["open"]));
    expect(store.getOpenRow()).toBe("7");
    expect(encodeView(store)).toBe("f.status.in=open");
  });

  test("a row opens in Edit mode too", () => {
    const { store } = createHarness(true);
    store.setOpenRow("7");
    expect(store.getOpenRow()).toBe("7");
  });
});
