import { describe, expect, test } from "bun:test";

import {
  listGridCapabilities,
  type DataSourceCapabilities,
} from "./capabilities.ts";
import { TEST_DEF, TEST_SEARCH_FIELDS, UNTIERED } from "./grid-def.fixture.ts";
import { defaultQuery, type QueryAction } from "./query-actions.ts";
import type { QueryState } from "./query-state.ts";
import { createQueryStore, resolveHistoryWrite } from "./query-store.ts";

const BASE = defaultQuery(TEST_DEF);
const MEMORY: DataSourceCapabilities = listGridCapabilities(TEST_DEF, true);
const SERVER: DataSourceCapabilities = {
  ...UNTIERED,
  holdsAllRows: false,
  viewTypes: ["table", "list", "cards", "board"],
  allows: (query) =>
    query.filters.every(
      (filter) =>
        filter.field === "status" &&
        filter.op === "in" &&
        "values" in filter &&
        filter.values.length === 1,
    ),
  filterOps: {
    status: ["in"],
    region: ["in"],
    created_at: ["between"],
    total: ["between"],
  },
  sortFields: ["created_at", "total"],
  searchFields: TEST_SEARCH_FIELDS,
};

describe("the query store", () => {
  test("the store applies its capabilities", () => {
    const store = createQueryStore(TEST_DEF, MEMORY, BASE);
    store.dispatch({ type: "setSort", field: "name", direction: "asc" });
    store.dispatch({
      type: "setFilter",
      filter: { field: "region", op: "in", values: ["north"] },
    });
    store.dispatch({
      type: "setFilter",
      filter: { field: "total", op: "between", min: "5", max: "9" },
    });
    expect(store.getQuery()).toMatchObject({
      filters: [
        { field: "region", op: "in", values: ["north"] },
        { field: "total", op: "between", min: "5", max: "9" },
      ],
      sort: [{ field: "name", direction: "asc" }],
    });
  });
});

describe("the store and browser history", () => {
  test("a filter, search, sort or view type change asks for a new history entry", () => {
    const store = createQueryStore(TEST_DEF, MEMORY, BASE);
    expect(store.getHistoryWrite()).toBe("replace");
    store.dispatch({
      type: "setFilter",
      filter: { field: "status", op: "in", values: ["open"] },
    });
    expect(store.getHistoryWrite()).toBe("push");
    store.dispatch({ type: "setSearch", value: "abc" });
    expect(store.getHistoryWrite()).toBe("push");
    store.setViewType("list");
    expect(store.getHistoryWrite()).toBe("push");
    store.dispatch({ type: "clearSearch" });
    expect(store.getHistoryWrite()).toBe("push");
    store.dispatch({ type: "reset" });
    expect(store.getHistoryWrite()).toBe("push");
  });

  test("a typed search pushes when the previous write was not one and replaces when it was, and a clear always pushes", () => {
    const search: QueryAction = { type: "setSearch", value: "mok" };
    const clear: QueryAction = { type: "clearSearch" };
    const filter: QueryAction = {
      type: "setFilter",
      filter: { field: "status", op: "in", values: ["open"] },
    };
    expect(resolveHistoryWrite(search, "other")).toBe("push");
    expect(resolveHistoryWrite(search, "search")).toBe("replace");
    expect(resolveHistoryWrite(clear, "search")).toBe("push");
    expect(
      resolveHistoryWrite(
        { type: "batch", actions: [search, search] },
        "search",
      ),
    ).toBe("replace");
    expect(
      resolveHistoryWrite(
        { type: "batch", actions: [search, clear] },
        "search",
      ),
    ).toBe("push");
    expect(
      resolveHistoryWrite(
        { type: "batch", actions: [search, filter] },
        "search",
      ),
    ).toBe("push");
    expect(resolveHistoryWrite({ type: "batch", actions: [] }, "search")).toBe(
      "push",
    );
    expect(resolveHistoryWrite(filter, "search")).toBe("push");
  });

  test("a typing run is one history entry, and anything else starts a new run", () => {
    const store = createQueryStore(TEST_DEF, MEMORY, BASE);
    store.dispatch({ type: "setSearch", value: "mok" });
    expect(store.getHistoryWrite()).toBe("push");
    store.dispatch({ type: "setSearch", value: "mokini mandla" });
    expect(store.getHistoryWrite()).toBe("replace");
    store.setViewType("list");
    store.dispatch({ type: "setSearch", value: "lerato" });
    expect(store.getHistoryWrite()).toBe("push");
    store.replace({ ...BASE, search: "abc" });
    store.dispatch({ type: "setSearch", value: "abcd" });
    expect(store.getHistoryWrite()).toBe("push");
    store.endSearchRun();
    store.dispatch({ type: "setSearch", value: "abcde" });
    expect(store.getHistoryWrite()).toBe("push");
    store.dispatch({ type: "clearSearch" });
    expect(store.getHistoryWrite()).toBe("push");
    store.dispatch({ type: "setSearch", value: "xyz" });
    expect(store.getHistoryWrite()).toBe("push");
  });

  test("a change to several parts of the query is one batch: one emit and one history entry", () => {
    const store = createQueryStore(TEST_DEF, MEMORY, {
      ...BASE,
      filters: [{ field: "region", op: "in", values: ["north"] }],
    });
    let emitted = 0;
    store.subscribe(() => {
      emitted += 1;
    });
    store.dispatch({
      type: "batch",
      actions: [
        { type: "removeFilter", field: "region" },
        {
          type: "setFilter",
          filter: { field: "status", op: "in", values: ["open"] },
        },
        { type: "setSort", field: "total", direction: "desc" },
      ],
    });
    expect(emitted).toBe(1);
    expect(store.getHistoryWrite()).toBe("push");
    expect(store.getQuery().filters).toEqual([
      { field: "status", op: "in", values: ["open"] },
    ]);
    expect(store.getQuery().sort).toEqual([
      { field: "total", direction: "desc" },
    ]);
    store.dispatch({
      type: "batch",
      actions: [{ type: "setSearch", value: "abc" }],
    });
    expect(emitted).toBe(2);
    expect(store.getHistoryWrite()).toBe("push");
    store.dispatch({ type: "batch", actions: [] });
    expect(emitted).toBe(2);
  });

  test("replace loads a query and a view type from the URL without a new entry", () => {
    const store = createQueryStore(TEST_DEF, MEMORY, BASE);
    let emitted = 0;
    store.subscribe(() => {
      emitted += 1;
    });
    store.setViewType("board");
    const next: QueryState = {
      ...BASE,
      filters: [{ field: "region", op: "in", values: ["north"] }],
    };
    store.replace(next, "list");
    expect(store.getQuery()).toEqual(next);
    expect(store.getViewType()).toBe("list");
    expect(store.getHistoryWrite()).toBe("replace");
    store.replace(BASE);
    expect(store.getViewType()).toBe("list");
    expect(emitted).toBe(3);
  });

  test("replace keeps what did not change, so nothing refetches for it", () => {
    const store = createQueryStore(TEST_DEF, MEMORY, BASE);
    store.dispatch({
      type: "setFilter",
      filter: { field: "status", op: "in", values: ["open"] },
    });
    const before = store.getQuery();
    const listOpen = (): QueryState["filters"] => [
      { field: "status", op: "in", values: ["open"] },
    ];
    store.replace({ ...before, filters: listOpen() }, "board");
    expect(store.getQuery()).toBe(before);
    expect(store.getViewType()).toBe("board");
    store.replace({
      ...before,
      filters: listOpen(),
      sort: [{ field: "total", direction: "asc" }],
    });
    expect(store.getQuery()).not.toBe(before);
    expect(store.getQuery().filters).toBe(before.filters);
    expect(store.getQuery().sort).toEqual([
      { field: "total", direction: "asc" },
    ]);
  });

  test("the same filters in another order are the query it already holds", () => {
    const store = createQueryStore(TEST_DEF, MEMORY, {
      ...defaultQuery(TEST_DEF),
      filters: [
        { field: "status", op: "in", values: ["open"] },
        { field: "region", op: "in", values: ["north"] },
      ],
    });
    const before = store.getQuery();
    store.replace(
      { ...before, filters: [...before.filters].reverse() },
      "cards",
    );
    expect(store.getQuery()).toBe(before);
    expect(store.getViewType()).toBe("cards");
  });

  test("a query from outside that nothing answers becomes the default", () => {
    const store = createQueryStore(TEST_DEF, SERVER, BASE);
    store.replace({
      ...BASE,
      filters: [{ field: "region", op: "in", values: ["north"] }],
    });
    expect(store.getQuery()).toEqual(BASE);
    store.replace({
      ...BASE,
      filters: [{ field: "status", op: "in", values: ["nope"] }],
    });
    expect(store.getQuery()).toEqual(BASE);
    const open: QueryState = {
      ...BASE,
      filters: [{ field: "status", op: "in", values: ["open"] }],
    };
    store.replace(open);
    expect(store.getQuery()).toEqual(open);
    expect(
      createQueryStore(TEST_DEF, SERVER, {
        ...BASE,
        sort: [{ field: "missing", direction: "asc" }],
        filters: [{ field: "region", op: "in", values: ["north"] }],
      }).getQuery(),
    ).toEqual(BASE);
  });
});
