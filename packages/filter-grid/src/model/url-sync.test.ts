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
import { encodeStore, encodeView } from "./url-state.ts";
import { createUrlSync, type GridUrl } from "./url-sync.ts";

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
  const address = encodeStore(store);
  const sync = createUrlSync(store, {
    read: () => address,
    subscribe: () => () => undefined,
    write: (queryString, history) => {
      written.push({ queryString, history });
    },
  });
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
    sync.navigate("f.nope=1&view-type=sideways");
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

  test("a navigation to a given value is followed", () => {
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
    expect(encodeView(store)).toBe("f.status.in=open&view-type=table");
  });

  test("a row opens in Edit mode too", () => {
    const { store } = createHarness(true);
    store.setOpenRow("7");
    expect(store.getOpenRow()).toBe("7");
  });
});

interface MemoryUrl extends GridUrl {
  entries: string[];
  at: number;
  back: () => void;
  set: (queryString: string) => void;
}

function createMemoryUrl(initial = ""): MemoryUrl {
  const listeners = new Set<() => void>();
  const url: MemoryUrl = {
    entries: [initial],
    at: 0,
    read: () => url.entries[url.at],
    write: (queryString, history) => {
      if (history === "push") {
        url.entries = [...url.entries.slice(0, url.at + 1), queryString];
        url.at += 1;
      } else {
        url.entries[url.at] = queryString;
      }
    },
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    back: () => {
      url.at -= 1;
      listeners.forEach((listener) => listener());
    },
    set: (queryString) => {
      url.entries[url.at] = queryString;
      listeners.forEach((listener) => listener());
    },
  };
  return url;
}

describe("an in-memory url adapter", () => {
  function connect(url: MemoryUrl) {
    const source = createMemoryDataSource(DEF, []);
    const store = createQueryStore(DEF, source.capabilities, defaultQuery(DEF));
    const sync = createUrlSync(store, url);
    sync.navigate(url.read());
    sync.start();
    url.subscribe(() => sync.navigate(url.read()));
    return store;
  }

  test("a filter pushes an entry, a typing run replaces it, and Back lands on the entry before", () => {
    const url = createMemoryUrl();
    const store = connect(url);
    store.dispatch(setStatus(["open"]));
    expect(url.entries).toEqual(["", "f.status.in=open"]);
    store.dispatch({ type: "setSearch", value: "acme" });
    store.dispatch({ type: "setSearch", value: "acme co" });
    expect(url.entries).toEqual([
      "",
      "f.status.in=open",
      "f.status.in=open&q=acme+co",
    ]);
    url.back();
    expect(store.getQuery().filters).toEqual([statusFilter(["open"])]);
    expect(store.getQuery().search).toBeNull();
  });

  test("an initial query given to a grid whose address holds none of its keys is left out of the address until the next change", () => {
    const url = createMemoryUrl();
    const source = createMemoryDataSource(DEF, []);
    const store = createQueryStore(DEF, source.capabilities, {
      ...defaultQuery(DEF),
      filters: [statusFilter(["open"])],
    });
    createUrlSync(store, url).start();
    expect(url.entries).toEqual([""]);
    store.dispatch({ type: "setSearch", value: "acme" });
    expect(url.entries).toEqual(["", "f.status.in=open&q=acme"]);
  });

  test("Back to an address holding none of the grid's keys returns to the initial query it stands for", () => {
    const url = createMemoryUrl();
    const source = createMemoryDataSource(DEF, []);
    const store = createQueryStore(DEF, source.capabilities, {
      ...defaultQuery(DEF),
      filters: [statusFilter(["open"])],
    });
    const sync = createUrlSync(store, url, encodeStore(store));
    sync.navigate(url.read());
    sync.start();
    url.subscribe(() => sync.navigate(url.read()));
    store.dispatch({ type: "setSearch", value: "acme" });
    url.back();
    expect(store.getQuery().filters).toEqual([statusFilter(["open"])]);
    expect(store.getQuery().search).toBeNull();
  });

  test("a change made outside the grid enters the store and is not written back", () => {
    const url = createMemoryUrl("f.status.in=done");
    const store = connect(url);
    expect(store.getQuery().filters).toEqual([statusFilter(["done"])]);
    url.set("view-type=board");
    expect(store.getViewType()).toBe("board");
    expect(store.getQuery().filters).toEqual([]);
    expect(url.entries).toEqual(["view-type=board"]);
  });
});
