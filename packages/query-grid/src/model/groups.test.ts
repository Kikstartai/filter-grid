import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import { listFilterChips } from "./chips.ts";
import type { BaseFieldDef, GridRow, GridValue } from "./grid-def.ts";
import { validateFilterOps, validateQueryValues } from "./query-validate.ts";
import { resolveFieldKind } from "./operators.ts";
import type { Filter, QueryState } from "./query-state.ts";
import type { NarrowedState, AvailabilityContext } from "./capabilities.ts";
import {
  createTestSource,
  settle,
  TEST_DEF,
  TEST_INDEXES,
} from "./grid-def.fixture.ts";
import {
  BLANK_GROUP,
  createGroupStore,
  getGroupQuery,
  sortGroups,
  toGroupFilter,
  toGroupValue,
} from "./groups.ts";
import { matchesFilter } from "./filter-values.ts";
import {
  arbitraryCell,
  arbitraryDecimal,
  FC_PARAMS,
  FC_TIMEOUT,
  getWideField,
  WIDE_DEF,
} from "./query.fixture.ts";
import { gridDefCapabilities, isAggregateQuery, planQuery } from "./indexes.ts";
import type { IndexedGridDef } from "./grid-def.ts";
import { createMemorySource } from "./memory-source.ts";
import {
  applyAction,
  defaultQuery,
  explainUnavailable,
  listAvailability,
} from "./query-actions.ts";
import { createQueryStore } from "./query-store.ts";
import { createRowStore } from "./row-store.ts";
import { decodeQuery, encodeQuery } from "./query-url.ts";
import type { GroupHeader } from "./data-source.ts";
import { initialAvailabilityContext } from "./availability-store.ts";

const DEF: IndexedGridDef = { ...TEST_DEF, indexes: TEST_INDEXES };
const BASE = defaultQuery(DEF);
const CAPABILITIES = gridDefCapabilities(DEF);
const signal = new AbortController().signal;

function header(value: string, count: number): GroupHeader {
  return { value, label: null, count, capped: false, sums: null };
}

function contextFor(query: QueryState, over: boolean): AvailabilityContext {
  const narrowed: NarrowedState = {
    limit: 1000,
    and: { rows: over ? 1000 : 40, over, capped: over },
    or: null,
    andBasis: CAPABILITIES.narrowBasis({ ...query, combine: "and" }),
    orBasis: CAPABILITIES.narrowBasis({ ...query, combine: "or" }),
  };
  return {
    capabilities: CAPABILITIES,
    allSearchMatchesLoaded: false,
    narrowed,
  };
}

const ROWS: GridRow[] = Array.from({ length: 12 }, (_, index) => ({
  id: `row-${String(index).padStart(2, "0")}`,
  number: index,
  created_at: new Date(Date.UTC(2026, 0, 1 + index)).toISOString(),
  total: (index + 1) * 100,
  status: index % 3 === 0 ? "done" : "open",
  region: index % 2 === 0 ? "north" : "south",
  name: `Name ${index}`,
  note: index % 4 === 0 ? null : "gift",
}));

describe("what may be grouped", () => {
  test("the equality fields group, and a bare id does not", () => {
    expect(CAPABILITIES.groupFields).toEqual(["status", "region"]);
    expect(createMemorySource(TEST_DEF, []).capabilities.groupFields).toEqual([
      "status",
      "region",
      "name",
      "note",
    ]);
  });

  test("the counted field groups at any size; another field only over a narrowed set", () => {
    const over = contextFor(BASE, true);
    expect(listAvailability(DEF, BASE, over).groups).toEqual(["status"]);
    expect(
      explainUnavailable(DEF, BASE, { kind: "group", field: "region" }, over),
    ).toMatchObject({ code: "narrow_first", field: "region", rows: 1000 });
    expect(listAvailability(DEF, BASE, contextFor(BASE, false)).groups).toEqual(
      ["status", "region"],
    );
    expect(CAPABILITIES.isNarrowed({ ...BASE, group: ["region"] })).toBe(true);
    expect(CAPABILITIES.isNarrowed({ ...BASE, group: ["status"] })).toBe(false);
  });

  test("a group needs an index for the rows of one group, and never joins the search or match any", () => {
    const byTotal: QueryState = {
      ...BASE,
      sort: [{ field: "total", direction: "asc" }],
    };
    expect(CAPABILITIES.canRun({ ...byTotal, group: ["status"] })).toBe(true);
    expect(CAPABILITIES.canRun({ ...byTotal, group: ["region"] })).toBe(false);
    expect(
      explainUnavailable(
        DEF,
        byTotal,
        { kind: "group", field: "region" },
        contextFor(byTotal, false),
      ).code,
    ).toBe("no_group_with");
    expect(
      CAPABILITIES.canRun({ ...BASE, search: "abc", group: ["status"] }),
    ).toBe(false);
    expect(
      CAPABILITIES.canRun({
        ...BASE,
        combine: "or",
        filters: [
          { field: "status", op: "any_of", values: ["open"] },
          { field: "region", op: "any_of", values: ["north"] },
        ],
        group: ["status"],
      }),
    ).toBe(false);
    expect(CAPABILITIES.canRun({ ...BASE, group: ["name"] })).toBe(false);
  });

  test("the action, the URL and the chip", () => {
    const context = contextFor(BASE, false);
    const grouped = applyAction(
      DEF,
      BASE,
      { type: "setGroup", field: "region" },
      context,
    );
    expect(grouped.group).toEqual(["region"]);
    const params = encodeQuery(DEF, grouped);
    expect(params.get("group")).toBe("region");
    expect(decodeQuery(DEF, params)).toEqual(grouped);
    expect(encodeQuery(DEF, BASE).has("group")).toBe(false);
    const chip = listFilterChips(DEF, grouped).find(
      (item) => item.kind === "group",
    );
    expect(chip).toEqual({
      id: "group",
      kind: "group",
      field: "region",
      clear: { type: "setGroup", field: null },
    });
    expect(
      applyAction(DEF, grouped, { type: "setGroup", field: null }, context)
        .group,
    ).toEqual([]);
  });
});

describe("review fixes", () => {
  test("a client grid never groups under match any, like the server", () => {
    const memory = createMemorySource(TEST_DEF, []).capabilities;
    const either: QueryState = {
      ...BASE,
      combine: "or",
      filters: [
        { field: "status", op: "any_of", values: ["open"] },
        { field: "region", op: "any_of", values: ["north"] },
      ],
    };
    expect(memory.canRun(either)).toBe(true);
    expect(memory.canRun({ ...either, group: ["status"] })).toBe(false);
    expect(memory.canRun({ ...BASE, combine: "or", group: ["status"] })).toBe(
      true,
    );
  });

  test("a missing value is a group only on a nullable field", async () => {
    const rows: GridRow[] = [
      { id: "a", status: "open", name: null, note: null },
      { id: "b", status: "open", name: "B", note: "x" },
    ];
    const source = createMemorySource(TEST_DEF, rows);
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
    const source = createMemorySource(TEST_DEF, rows);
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

  test("the core of a plan carries no group, so sizing a grouped query asks for no group index", () => {
    const plan = planQuery(DEF, {
      ...BASE,
      group: ["region"],
      filters: [{ field: "note", op: "contains", value: "gift" }],
    });
    expect(plan?.core.group).toEqual([]);
    const any = planQuery(DEF, {
      ...BASE,
      group: ["region"],
      combine: "or",
      filters: [
        { field: "status", op: "any_of", values: ["open"] },
        { field: "region", op: "any_of", values: ["north"] },
      ],
    });
    expect(any?.terms?.every((term) => term.group.length === 0)).toBe(true);
  });

  test("a reserved value on the counted field is not answered by the counters", () => {
    expect(
      isAggregateQuery(["status"], {
        ...BASE,
        filters: [{ field: "status", op: "any_of", values: ["open"] }],
      }),
    ).toBe(true);
    const blanks: Filter[] = [
      { field: "status", op: "any_of", values: ["open", null] },
      { field: "status", op: "blank" },
      { field: "status", op: "not_blank" },
      { field: "status", op: "none_of", values: ["open"] },
    ];
    for (const filter of blanks) {
      expect(isAggregateQuery(["status"], { ...BASE, filters: [filter] })).toBe(
        false,
      );
    }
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
                source: "aggregate",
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
      filters: [{ field: "status", op: "any_of", values: ["open"] }],
    };
    expect(getGroupQuery(TEST_DEF, query, ["north"])).toEqual({
      ...query,
      group: [],
      filters: [
        { field: "status", op: "any_of", values: ["open"] },
        { field: "region", op: "any_of", values: ["north"] },
      ],
    });
    expect(
      getGroupQuery(
        TEST_DEF,
        {
          ...query,
          filters: [
            { field: "region", op: "any_of", values: ["north", "south"] },
          ],
        },
        ["south"],
      ).filters,
    ).toEqual([{ field: "region", op: "any_of", values: ["south"] }]);
    expect(getGroupQuery(TEST_DEF, query, [BLANK_GROUP]).filters).toEqual([
      { field: "status", op: "any_of", values: ["open"] },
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
  });
});

describe("the group store", () => {
  test("the headers load once, and a collapsed group loads no rows", async () => {
    const pages: QueryState[] = [];
    const source = createTestSource(CAPABILITIES, {
      fetchGroups: async () => ({
        groups: [header("done", 4), header("open", 8)],
        source: "aggregate",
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
    expect(state).toMatchObject({ loaded: true, source: "aggregate" });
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
      filters: [{ field: "status", op: "any_of", values: ["done"] }],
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
    const source = createTestSource(CAPABILITIES, {
      fetchGroups: async () => ({
        groups: [header("nowhere", 1)],
        source: "live",
        truncated: false,
      }),
      fetchPage: async () => {
        pages += 1;
        return { rows: [], nextCursor: null, hasNext: false };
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
      error: { code: "unindexed_query" },
    });
    expect(pages).toBe(0);
  });
});

describe("the in-memory source groups", () => {
  const source = createMemorySource(TEST_DEF, ROWS);

  test("by any equality field, with counts and sums, under the other filters", async () => {
    const result = await source.fetchGroups(
      {
        ...BASE,
        group: ["region"],
        filters: [{ field: "status", op: "any_of", values: ["open"] }],
      },
      signal,
    );
    expect(result).toMatchObject({ source: "live", truncated: false });
    expect(result.groups).toEqual([
      {
        value: "north",
        label: null,
        count: 4,
        capped: false,
        sums: { total: 300 + 500 + 900 + 1100, number: 2 + 4 + 8 + 10 },
      },
      {
        value: "south",
        label: null,
        count: 4,
        capped: false,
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
        return { rows: ROWS.slice(0, 2), nextCursor: null, hasNext: false };
      },
    });
    const store = createQueryStore(DEF, CAPABILITIES, BASE);
    const rowStore = createRowStore(store, source, 50);
    rowStore.subscribe(() => undefined);
    await settle();
    expect(pages).toBe(1);
    store.dispatch(
      { type: "setGroup", field: "status" },
      initialAvailabilityContext(store.capabilities),
    );
    await settle();
    expect(pages).toBe(1);
    expect(rowStore.getState().query.group).toEqual(["status"]);
    store.dispatch(
      {
        type: "setFilter",
        filter: { field: "status", op: "any_of", values: ["open"] },
      },
      initialAvailabilityContext(store.capabilities),
    );
    await settle();
    expect(pages).toBe(2);
  });
});

const GROUPED = ["status", "kind", "flag", "number", "name", "note", "day"].map(
  getWideField,
);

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
                : resolveFieldKind(field) === "text",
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

const EVERY_FIELD_INDEXED: IndexedGridDef = {
  ...WIDE_DEF,
  indexes: WIDE_DEF.fields.map((field) => ({
    filter: [field.key],
    sort: ["created_at"],
  })),
};

// A server reads each group value as Postgres writes it as text, which never puts a number in exponent form.
function arbitraryServerCell(field: BaseFieldDef): fc.Arbitrary<GridValue> {
  return field.type === "decimal"
    ? fc.option(arbitraryDecimal)
    : arbitraryCell(field);
}

describe("a group a server allows", () => {
  test(
    "opens with a query the server accepts, whatever the group field's kind",
    () => {
      const groupFields =
        gridDefCapabilities(EVERY_FIELD_INDEXED).groupFields.map(getWideField);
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
      [{ field: "name", op: "equals", value: "Acme" }],
    );
    expect(
      getGroupQuery(EVERY_FIELD_INDEXED, { ...query, group: ["number"] }, ["7"])
        .filters,
    ).toEqual([{ field: "number", op: "equals", value: "7" }]);
    expect(
      getGroupQuery(EVERY_FIELD_INDEXED, { ...query, group: ["kind"] }, ["a"])
        .filters,
    ).toEqual([{ field: "kind", op: "any_of", values: ["a"] }]);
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
