import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import { listFilterChips } from "./chips.ts";
import type { BaseFieldDef, GridRow, GridValue } from "./grid-def.ts";
import { validateFilterOps, validateQueryValues } from "./query-validate.ts";
import { resolveFilterType } from "./operators.ts";
import type { QueryState } from "./query-state.ts";
import {
  createTestSource,
  settle,
  TEST_DEF,
  TEST_FORMAT,
} from "./grid-def.fixture.ts";
import {
  BLANK_GROUP,
  createGroupStore,
  getGroupQuery,
  GROUP_KEEP_ORDER,
  resolveGroupMore,
  sortGroups,
  toGroupFilter,
  toGroupKey,
  toGroupLayout,
  toGroupsResult,
  readGroupValue,
  toGroupValue,
  type GroupBucket,
  type GroupNode,
} from "./groups.ts";
import { matchesFilter } from "./match-row.ts";
import {
  arbitraryCell,
  arbitraryDecimal,
  FC_PARAMS,
  FC_TIMEOUT,
  getWideField,
  WIDE_DEF,
} from "./query.fixture.ts";
import { listGridCapabilities } from "./capabilities.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";
import {
  applyAction,
  defaultQuery,
  listAvailability,
} from "./query-actions.ts";
import { createQueryStore } from "./query-store.ts";
import { createRowStore } from "./row-store.ts";
import { decodeQuery, encodeQuery } from "./query-url.ts";
import type { GroupHeader } from "./data-source.ts";

const DEF = TEST_DEF;
const BASE = defaultQuery(DEF);
const CAPABILITIES = listGridCapabilities(DEF);
const signal = new AbortController().signal;

function header(value: string, count: number): GroupHeader {
  return { value, label: null, count, sums: null };
}

const ROWS: GridRow[] = Array.from({ length: 12 }, (_, index) => ({
  id: `00000000-0000-7000-8000-0000000000${String(index).padStart(2, "0")}`,
  number: index,
  created_at: new Date(Date.UTC(2026, 0, 1 + index)).toISOString(),
  total: (index + 1) * 100,
  status: index % 3 === 0 ? "done" : "open",
  region: index % 2 === 0 ? "north" : "south",
  name: `Name ${index}`,
  note: index % 4 === 0 ? null : "gift",
}));

describe("what may be grouped", () => {
  test("every field the def's groups list groups, on a server grid and a client grid alike", () => {
    expect(CAPABILITIES.groupFields).toEqual([
      "status",
      "region",
      "name",
      "note",
    ]);
    expect(
      createMemoryDataSource(TEST_DEF, []).capabilities.groupFields,
    ).toEqual(["status", "region", "name", "note"]);
  });

  test("a group joins any filter, the search and Match any", () => {
    expect(listAvailability(DEF, BASE, CAPABILITIES).groups).toEqual(
      CAPABILITIES.groupFields,
    );
    expect(
      CAPABILITIES.allows({ ...BASE, search: "abc", group: ["status"] }),
    ).toBe(true);
    expect(
      CAPABILITIES.allows({
        ...BASE,
        combine: "or",
        filters: [
          { field: "status", op: "in", values: ["open"] },
          { field: "total", op: "not_between", min: "1", max: "2" },
        ],
        group: ["region", "status"],
      }),
    ).toBe(true);
  });

  test("the action, the URL and the chip", () => {
    const grouped = applyAction(
      DEF,
      BASE,
      { type: "setGroup", field: "region" },
      CAPABILITIES,
    );
    expect(grouped.group).toEqual(["region"]);
    const params = encodeQuery(DEF, grouped);
    expect(params.get("group")).toBe("region");
    expect(decodeQuery(DEF, params)).toEqual(grouped);
    expect(encodeQuery(DEF, BASE).has("group")).toBe(false);
    const chip = listFilterChips(DEF, grouped, TEST_FORMAT).find(
      (item) => item.type === "group",
    );
    expect(chip).toEqual({
      id: "group",
      type: "group",
      field: "region",
      clear: { type: "setGroup", field: null },
    });
    expect(
      applyAction(DEF, grouped, { type: "setGroup", field: null }, CAPABILITIES)
        .group,
    ).toEqual([]);
  });
});

describe("review fixes", () => {
  test("a client grid groups under match any", () => {
    const memory = createMemoryDataSource(TEST_DEF, []).capabilities;
    const either: QueryState = {
      ...BASE,
      combine: "or",
      filters: [
        { field: "status", op: "in", values: ["open"] },
        { field: "region", op: "in", values: ["north"] },
      ],
    };
    expect(memory.allows(either)).toBe(true);
    expect(memory.allows({ ...either, group: ["status"] })).toBe(true);
    expect(memory.allows({ ...BASE, combine: "or", group: ["status"] })).toBe(
      true,
    );
  });

  test("a missing value is a group only on a nullable field", async () => {
    const rows: GridRow[] = [
      { id: "a", status: "open", name: null, note: null },
      { id: "b", status: "open", name: "B", note: "x" },
    ];
    const source = createMemoryDataSource(TEST_DEF, rows);
    const byName = await source.fetchGroups(
      { ...BASE, group: ["name"] },
      signal,
    );
    expect(byName.groups.map((group) => group.value)).toEqual(["B"]);
    const byNote = await source.fetchGroups(
      { ...BASE, group: ["note"] },
      signal,
    );
    expect(byNote.groups.map((group) => group.value).sort()).toEqual([
      BLANK_GROUP,
      "x",
    ]);
  });

  test("an empty text is counted in the blank group, which opens on it", async () => {
    const rows: GridRow[] = [
      { id: "a", status: "open", note: "" },
      { id: "b", status: "open", note: null },
      { id: "c", status: "open", note: "x" },
    ];
    const source = createMemoryDataSource(TEST_DEF, rows);
    const query: QueryState = { ...BASE, group: ["note"] };
    const { groups } = await source.fetchGroups(query, signal);
    const blank = groups.find((group) => group.value === BLANK_GROUP);
    expect(groups.map((group) => group.value).sort()).toEqual([
      BLANK_GROUP,
      "x",
    ]);
    expect(blank?.count).toBe(2);
    const page = await source.fetchPage(
      getGroupQuery(TEST_DEF, query, [BLANK_GROUP]),
      10,
      signal,
    );
    expect(page.rows.map((row) => row.id).sort()).toEqual(["a", "b"]);
  });

  test("the header load stops with its last reader and starts again for the next", async () => {
    const signals: AbortSignal[] = [];
    const source = createTestSource(CAPABILITIES, {
      fetchGroups: (_query, given) => {
        signals.push(given);
        return new Promise((resolve) =>
          setTimeout(
            () =>
              resolve({
                groups: [header("open", 1)],
                truncated: false,
              }),
            5,
          ),
        );
      },
    });
    const groupStore = createGroupStore(DEF, source, {
      ...BASE,
      group: ["status"],
    });
    const stop = groupStore.subscribe(() => undefined);
    stop();
    expect(signals[0].aborted).toBe(true);
    groupStore.subscribe(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(signals).toHaveLength(2);
    expect(groupStore.getState()).toMatchObject({
      loaded: true,
      status: "idle",
    });
    expect(groupStore.getState().groups).toHaveLength(1);
  });
});

describe("the query of one group", () => {
  test("it is the query with that value and no group", () => {
    const query: QueryState = {
      ...BASE,
      group: ["region"],
      filters: [{ field: "status", op: "in", values: ["open"] }],
    };
    expect(getGroupQuery(TEST_DEF, query, ["north"])).toEqual({
      ...query,
      group: [],
      filters: [
        { field: "status", op: "in", values: ["open"] },
        { field: "region", op: "in", values: ["north"] },
      ],
    });
    expect(
      getGroupQuery(
        TEST_DEF,
        {
          ...query,
          filters: [{ field: "region", op: "in", values: ["north", "south"] }],
        },
        ["south"],
      ).filters,
    ).toEqual([{ field: "region", op: "in", values: ["south"] }]);
    expect(getGroupQuery(TEST_DEF, query, [BLANK_GROUP]).filters).toEqual([
      { field: "status", op: "in", values: ["open"] },
      { field: "region", op: "blank" },
    ]);
  });

  test("groups keep the order of the options, or the largest first", () => {
    expect(
      sortGroups(DEF, "status", [header("done", 9), header("open", 1)]).map(
        (group) => group.value,
      ),
    ).toEqual(["open", "done"]);
    expect(
      sortGroups(DEF, "name", [
        header("b", 2),
        header("a", 2),
        header("c", 7),
      ]).map((group) => group.value),
    ).toEqual(["c", "a", "b"]);
    expect(
      sortGroups(DEF, "name", [header(BLANK_GROUP, 2), header("a", 2)]).map(
        (group) => group.value,
      ),
    ).toEqual(["a", BLANK_GROUP]);
  });

  test("past the limit the largest groups are kept, ties by value in the field's sort order, whatever order the options give", () => {
    expect(GROUP_KEEP_ORDER).toEqual([
      { by: "count", direction: "desc" },
      { by: "value", direction: "asc", nulls: "last" },
    ]);
    const bucket = (value: string, count: number): GroupBucket => ({
      value,
      raw: value,
      label: null,
      count,
      sums: {},
    });
    const keep = (
      field: BaseFieldDef,
      buckets: GroupBucket[],
      limit: number,
    ): string[] =>
      toGroupsResult(
        { order: GROUP_KEEP_ORDER, limit },
        field,
        buckets,
      ).groups.map((group) => group.value);
    const text: BaseFieldDef = { key: "name", label: "Name", type: "text" };
    expect(
      keep(
        text,
        [bucket("open", 1), bucket("done", 9), bucket("b", 3), bucket("a", 3)],
        3,
      ),
    ).toEqual(["done", "a", "b"]);
    const tied = [bucket("10", 3), bucket("9", 3), bucket("100", 3)];
    const integer: BaseFieldDef = { key: "n", label: "N", type: "integer" };
    expect(keep(integer, tied, 2)).toEqual(["9", "10"]);
    expect(keep(text, tied, 2)).toEqual(["10", "100"]);
    expect(
      toGroupsResult({ order: GROUP_KEEP_ORDER, limit: 2 }, text, tied)
        .truncated,
    ).toBe(true);
  });
});

describe("the group store", () => {
  test("the headers load once, and a collapsed group loads no rows", async () => {
    const pages: QueryState[] = [];
    const source = createTestSource(CAPABILITIES, {
      fetchGroups: async () => ({
        groups: [header("done", 4), header("open", 8)],
        truncated: false,
      }),
      fetchPage: async (query) => {
        pages.push(query);
        return {
          rows: ROWS.filter((row) =>
            query.filters.some(
              (filter) =>
                filter.field === "status" &&
                "values" in filter &&
                filter.values.includes(String(row.status)),
            ),
          ).slice(0, 3),
          nextCursor: "next",
          hasNext: true,
        };
      },
    });
    const groupStore = createGroupStore(
      DEF,
      source,
      { ...BASE, group: ["status"] },
      3,
    );
    expect(groupStore.getState().loaded).toBe(false);
    groupStore.subscribe(() => undefined);
    await settle();
    const state = groupStore.getState();
    expect(state).toMatchObject({ loaded: true });
    expect(state.groups.map((group) => group.header.value)).toEqual([
      "open",
      "done",
    ]);
    expect(state.groups.every((group) => !group.expanded)).toBe(true);
    expect(pages).toEqual([]);

    groupStore.toggle("done");
    expect(groupStore.getState().groups[1]).toMatchObject({
      expanded: true,
      status: "loading",
    });
    await settle();
    expect(pages).toHaveLength(1);
    expect(pages[0]).toMatchObject({
      group: [],
      filters: [{ field: "status", op: "in", values: ["done"] }],
      cursor: null,
    });
    const done = groupStore.getState().groups[1];
    expect(done.rows.map((row) => row.status)).toEqual([
      "done",
      "done",
      "done",
    ]);
    expect(done.hasNext).toBe(true);
    expect(groupStore.getState().groups[0].rows).toEqual([]);

    groupStore.loadMore("done");
    await settle();
    expect(pages[1].cursor).toBe("next");
    expect(groupStore.getState().groups[1].rows).toHaveLength(6);

    groupStore.toggle("done");
    expect(groupStore.getState().groups[1].expanded).toBe(false);
    groupStore.toggle("done");
    await settle();
    expect(groupStore.getState().groups[1]).toMatchObject({ expanded: true });
    expect(groupStore.getState().groups[1].rows).toHaveLength(6);
    expect(pages).toHaveLength(2);
  });

  test("a failed header load is an error with its code", async () => {
    const source = createTestSource(CAPABILITIES, {
      fetchGroups: async () => {
        throw new Error("down");
      },
    });
    const groupStore = createGroupStore(DEF, source, {
      ...BASE,
      group: ["status"],
    });
    groupStore.subscribe(() => undefined);
    await settle();
    expect(groupStore.getState()).toMatchObject({
      status: "error",
      error: { code: "request_failed" },
      groups: [],
    });
  });

  test("a group whose rows nothing answers says so and fetches nothing", async () => {
    let pages = 0;
    const headersOnly = {
      ...CAPABILITIES,
      allows: (query: QueryState) => query.group.length > 0,
    };
    const source = createTestSource(headersOnly, {
      fetchGroups: async () => ({
        groups: [header("nowhere", 1)],
        truncated: false,
      }),
      fetchPage: async () => {
        pages += 1;
        return { rows: [], nextCursor: null };
      },
    });
    const groupStore = createGroupStore(DEF, source, {
      ...BASE,
      group: ["region"],
    });
    groupStore.subscribe(() => undefined);
    await settle();
    groupStore.toggle("nowhere");
    await settle();
    expect(groupStore.getState().groups[0]).toMatchObject({
      expanded: true,
      status: "error",
      error: { code: "invalid_query" },
    });
    expect(pages).toBe(0);
  });
});

describe("the in-memory source groups", () => {
  const source = createMemoryDataSource(TEST_DEF, ROWS);

  test("by any equality field, with counts and sums, under the other filters", async () => {
    const result = await source.fetchGroups(
      {
        ...BASE,
        group: ["region"],
        filters: [{ field: "status", op: "in", values: ["open"] }],
      },
      signal,
    );
    expect(result).toMatchObject({ truncated: false });
    expect(result.groups).toEqual([
      {
        value: "north",
        label: null,
        count: 4,
        sums: { total: 300 + 500 + 900 + 1100, number: 2 + 4 + 8 + 10 },
      },
      {
        value: "south",
        label: null,
        count: 4,
        sums: { total: 200 + 600 + 800 + 1200, number: 1 + 5 + 7 + 11 },
      },
    ]);
  });

  test("an empty value is its own group, and its rows are the rows with no value", async () => {
    const result = await source.fetchGroups(
      { ...BASE, group: ["note"] },
      signal,
    );
    expect(result.groups.map((group) => [group.value, group.count])).toEqual([
      ["gift", 9],
      [BLANK_GROUP, 3],
    ]);
    const page = await source.fetchPage(
      getGroupQuery(TEST_DEF, { ...BASE, group: ["note"] }, [BLANK_GROUP]),
      20,
      signal,
    );
    expect(page.rows).toHaveLength(3);
    expect(page.rows.every((row) => row.note === null)).toBe(true);
  });

  test("a group store over it pages each group on its own", async () => {
    const groupStore = createGroupStore(
      TEST_DEF,
      source,
      {
        ...BASE,
        group: ["status"],
        sort: [{ field: "total", direction: "asc" }],
      },
      2,
    );
    groupStore.subscribe(() => undefined);
    await settle();
    groupStore.toggle("open");
    await settle();
    groupStore.loadMore("open");
    await settle();
    const open = groupStore.getState().groups[0];
    expect(open.header).toMatchObject({ value: "open", count: 8 });
    expect(open.rows.map((row) => row.total)).toEqual([200, 300, 500, 600]);
    expect(open.hasNext).toBe(true);
  });
});

describe("the main row store and a group change", () => {
  test("setting or clearing the group does not reload the rows", async () => {
    let pages = 0;
    const source = createTestSource(CAPABILITIES, {
      fetchPage: async () => {
        pages += 1;
        return { rows: ROWS.slice(0, 2), nextCursor: null };
      },
    });
    const store = createQueryStore(DEF, CAPABILITIES, BASE);
    const rowStore = createRowStore(store, source, 50);
    rowStore.subscribe(() => undefined);
    await settle();
    expect(pages).toBe(1);
    store.dispatch({ type: "setGroup", field: "status" });
    await settle();
    expect(pages).toBe(1);
    expect(rowStore.getState().query.group).toEqual(["status"]);
    store.dispatch({
      type: "setFilter",
      filter: { field: "status", op: "in", values: ["open"] },
    });
    await settle();
    expect(pages).toBe(2);
  });
});

const GROUPED = [
  "status",
  "category",
  "flag",
  "number",
  "name",
  "note",
  "day",
].map(getWideField);

describe("group properties", () => {
  test(
    "the filter of a cell's group matches that cell; a blank cell has a group only on a nullable field, and only text may have none",
    () => {
      const arbitrary = fc
        .constantFrom(...GROUPED)
        .chain((field) => fc.tuple(fc.constant(field), arbitraryCell(field)));
      fc.assert(
        fc.property(arbitrary, ([field, cell]) => {
          const value = toGroupValue(field, cell);
          if (value === null) {
            expect(
              cell === null
                ? field.nullable !== true
                : resolveFilterType(field) === "text",
            ).toBe(true);
            return;
          }
          const filter = toGroupFilter(field, value);
          expect(matchesFilter(field, filter, cell)).toBe(true);
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});

const EVERY_FIELD_INDEXED = WIDE_DEF;

// A server reads each group value as Postgres writes it as text, which never puts a number in exponent form.
function arbitraryServerCell(field: BaseFieldDef): fc.Arbitrary<GridValue> {
  return field.type === "decimal"
    ? fc.option(arbitraryDecimal)
    : arbitraryCell(field);
}

describe("a group a server allows", () => {
  test(
    "opens with a query the server accepts, whatever the group field's filter type",
    () => {
      const groupFields =
        listGridCapabilities(EVERY_FIELD_INDEXED).groupFields.map(getWideField);
      const arbitrary = fc
        .constantFrom(...groupFields)
        .chain((field) =>
          fc.tuple(fc.constant(field), arbitraryServerCell(field)),
        );
      fc.assert(
        fc.property(arbitrary, ([field, cell]) => {
          const value = toGroupValue(field, cell);
          if (value === null) {
            return;
          }
          const query = getGroupQuery(
            EVERY_FIELD_INDEXED,
            { ...defaultQuery(EVERY_FIELD_INDEXED), group: [field.key] },
            [value],
          );
          expect(validateFilterOps(EVERY_FIELD_INDEXED, query)).toBeNull();
          expect(validateQueryValues(EVERY_FIELD_INDEXED, query)).toBeNull();
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test("a text or number group opens on equals, a choice on a one-value list", () => {
    const query = { ...defaultQuery(EVERY_FIELD_INDEXED), group: ["name"] };
    expect(getGroupQuery(EVERY_FIELD_INDEXED, query, ["Acme"]).filters).toEqual(
      [{ field: "name", op: "eq", value: "Acme" }],
    );
    expect(
      getGroupQuery(EVERY_FIELD_INDEXED, { ...query, group: ["number"] }, ["7"])
        .filters,
    ).toEqual([{ field: "number", op: "eq", value: "7" }]);
    expect(
      getGroupQuery(EVERY_FIELD_INDEXED, { ...query, group: ["category"] }, [
        "a",
      ]).filters,
    ).toEqual([{ field: "category", op: "in", values: ["a"] }]);
  });

  test("a text the equals filter would read as another value heads no group", () => {
    const name = getWideField("name");
    expect(toGroupValue(name, "")).toBeNull();
    expect(toGroupValue(name, "  ")).toBeNull();
    expect(toGroupValue(name, "a\u0000b")).toBeNull();
    expect(toGroupValue(name, "Acme ")).toBeNull();
    expect(toGroupValue(name, "x".repeat(81))).toBeNull();
    expect(toGroupValue(name, "Acme")).toBe("Acme");
  });
});

describe("the grouped row list", () => {
  function node(path: string[], patch: Partial<GroupNode> = {}): GroupNode {
    return {
      key: toGroupKey(path, 2),
      path,
      header: {
        value: path[path.length - 1],
        label: null,
        count: 1,
        sums: null,
      },
      children: null,
      truncated: false,
      expanded: false,
      rows: [],
      hasNext: false,
      status: "idle",
      error: null,
      ...patch,
    };
  }
  const rows: GridRow[] = [{ id: 1 }, { id: 2 }];
  const leaf = node(["open", "north"], { expanded: true, rows, hasNext: true });

  test("an open parent lists its children, and each open leaf its rows and load more", () => {
    const layout = toGroupLayout(
      [
        node(["open"], {
          expanded: true,
          children: [leaf, node(["open", "south"])],
        }),
        node(["done"], { children: [node(["done", "north"])] }),
      ],
      TEST_DEF,
    );
    expect(layout.entries.map((entry) => entry.key)).toEqual([
      'group:["open"]',
      'group:["open","north"]',
      "row:1",
      "row:2",
      'more:["open","north"]',
      'group:["open","south"]',
      'group:["done"]',
    ]);
    expect(layout.rows).toEqual(rows);
    expect(layout.rowEntries).toEqual([2, 3]);
  });

  test("a closed parent hides its open leaves", () => {
    const layout = toGroupLayout(
      [node(["open"], { children: [leaf] })],
      TEST_DEF,
    );
    expect(layout.entries.map((entry) => entry.key)).toEqual([
      'group:["open"]',
    ]);
  });

  test("an open parent whose children were cut ends with a truncated entry", () => {
    const layout = toGroupLayout(
      [node(["open"], { expanded: true, truncated: true, children: [] })],
      TEST_DEF,
    );
    expect(layout.entries.at(-1)).toMatchObject({
      type: "more",
      more: "truncated",
    });
  });

  test("an open group's more entry is its error, then its loading, then its cut children or next page", () => {
    const error = { code: "query_timeout", params: {} };
    const open = (patch: Partial<GroupNode>) =>
      resolveGroupMore(node(["a"], { expanded: true, ...patch }));
    expect(
      open({ error, status: "error", children: [], truncated: true }),
    ).toBe("error");
    expect(open({ status: "loading", hasNext: true })).toBe("loading");
    expect(open({ children: [], truncated: true })).toBe("truncated");
    expect(open({ children: [], hasNext: true })).toBeNull();
    expect(open({ hasNext: true })).toBe("next");
    expect(open({})).toBeNull();
    expect(resolveGroupMore(node(["a"], { hasNext: true }))).toBeNull();
  });
});

describe("a group's value read back as the field's value", () => {
  test("a boolean, a number and a text come back typed, and a number that is not one stays text", () => {
    const flag: BaseFieldDef = { key: "f", label: "F", type: "boolean" };
    const count: BaseFieldDef = { key: "n", label: "N", type: "integer" };
    const name: BaseFieldDef = { key: "s", label: "S", type: "text" };
    expect(readGroupValue(flag, "false")).toBe(false);
    expect(readGroupValue(flag, "true")).toBe(true);
    expect(readGroupValue(count, "12")).toBe(12);
    expect(readGroupValue(count, "x")).toBe("x");
    expect(readGroupValue(name, "12")).toBe("12");
  });
});
