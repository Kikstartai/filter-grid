import { describe, expect, test } from "bun:test";

import type { GridRow, IndexedGridDef } from "./grid-def.ts";
import type { AvailabilityContext } from "./capabilities.ts";
import type { QueryState } from "./query-state.ts";
import { listFilterChips } from "./chips.ts";
import { settle, TEST_DEF, TEST_INDEXES } from "./grid-def.fixture.ts";
import {
  createGroupStore,
  getAverage,
  getGroupQuery,
  listAverages,
  toGroupKey,
} from "./groups.ts";
import { gridDefCapabilities } from "./indexes.ts";
import { createMemorySource } from "./memory-source.ts";
import {
  applyAction,
  defaultQuery,
  explainUnavailable,
  listAvailability,
} from "./query-actions.ts";
import { decodeQuery, encodeQuery } from "./query-url.ts";
import { validateQueryValues } from "./query-validate.ts";

const NESTED_DEF: IndexedGridDef = {
  ...TEST_DEF,
  aggregateBy: ["status", "region"],
  indexes: [
    ...TEST_INDEXES,
    { filter: ["status", "region"], sort: ["created_at"] },
  ],
};
const FLAT_DEF: IndexedGridDef = { ...TEST_DEF, indexes: TEST_INDEXES };
const NESTED = gridDefCapabilities(NESTED_DEF);
const FLAT = gridDefCapabilities(FLAT_DEF);
const BASE = defaultQuery(NESTED_DEF);
const LATER = {
  field: "created_at",
  op: "greater_than",
  value: "2026-01-03T00:00:00.000Z",
} as const;

function contextOf(capabilities = NESTED): AvailabilityContext {
  return { capabilities, allSearchMatchesLoaded: false, narrowed: null };
}

const ROWS: GridRow[] = Array.from({ length: 12 }, (_, index) => ({
  id: `row-${String(index).padStart(2, "0")}`,
  number: index,
  created_at: new Date(Date.UTC(2026, 0, 1 + index)).toISOString(),
  total: (index + 1) * 100,
  status: index % 3 === 0 ? "done" : "open",
  region: index % 2 === 0 ? "north" : "south",
  name: `Name ${index}`,
  note: null,
}));

describe("a second group level", () => {
  test("the URL holds both levels and one level as before", () => {
    const nested: QueryState = { ...BASE, group: ["status", "region"] };
    const params = encodeQuery(NESTED_DEF, nested);
    expect(params.get("group")).toBe("status,region");
    expect(decodeQuery(NESTED_DEF, params)).toEqual(nested);
    expect(
      encodeQuery(NESTED_DEF, { ...BASE, group: ["status"] }).get("group"),
    ).toBe("status");
    expect(
      decodeQuery(NESTED_DEF, new URLSearchParams("group=status,,region"))
        .group,
    ).toEqual(["status", "region"]);
  });

  test("a third level, a repeated level and an unknown field are refused", () => {
    expect(
      validateQueryValues(NESTED_DEF, {
        ...BASE,
        group: ["status", "region", "name"],
      }),
    ).toEqual({ code: "invalid_value", params: { field: "group" } });
    expect(
      validateQueryValues(NESTED_DEF, { ...BASE, group: ["status", "status"] }),
    ).toEqual({ code: "invalid_value", params: { field: "status" } });
    expect(
      validateQueryValues(NESTED_DEF, { ...BASE, group: ["status", "nope"] }),
    ).toEqual({ code: "unknown_field", params: { field: "nope" } });
  });

  test("only two aggregated fields nest, under filters the aggregate holds", () => {
    expect(NESTED.subgroupFields).toEqual(["status", "region"]);
    expect(FLAT.subgroupFields).toEqual(["status"]);
    expect(NESTED.canRun({ ...BASE, group: ["status", "region"] })).toBe(true);
    expect(
      NESTED.canRun({
        ...BASE,
        group: ["status", "region"],
        filters: [{ field: "status", op: "any_of", values: ["open"] }],
      }),
    ).toBe(true);
    expect(
      NESTED.canRun({
        ...BASE,
        group: ["status", "region"],
        filters: [LATER],
      }),
    ).toBe(false);
    expect(
      NESTED.canRun({ ...BASE, group: ["status"], filters: [LATER] }),
    ).toBe(true);
    expect(FLAT.canRun({ ...BASE, group: ["status", "region"] })).toBe(false);
    expect(
      NESTED.canRun({
        ...BASE,
        group: ["status", "region"],
        sort: [{ field: "total", direction: "asc" }],
      }),
    ).toBe(false);
  });

  test("the second select is available, then unavailable with its reason, then cleared", () => {
    const grouped: QueryState = { ...BASE, group: ["status"] };
    expect(
      listAvailability(NESTED_DEF, grouped, contextOf()).subgroups,
    ).toEqual(["region"]);
    expect(listAvailability(NESTED_DEF, BASE, contextOf()).subgroups).toEqual(
      [],
    );
    const filtered = { ...grouped, filters: [LATER] };
    expect(
      listAvailability(NESTED_DEF, filtered, contextOf()).subgroups,
    ).toEqual([]);
    expect(
      explainUnavailable(
        NESTED_DEF,
        filtered,
        { kind: "subgroup", field: "region" },
        contextOf(),
      ).code,
    ).toBe("subgroup_filtered");
    expect(
      explainUnavailable(
        FLAT_DEF,
        { ...BASE, group: ["region"] },
        { kind: "subgroup", field: "status" },
        contextOf(FLAT),
      ).code,
    ).toBe("subgroup_unaggregated");
    const nested = applyAction(
      NESTED_DEF,
      grouped,
      { type: "setSubgroup", field: "region" },
      contextOf(),
    );
    expect(nested.group).toEqual(["status", "region"]);
    expect(
      listFilterChips(NESTED_DEF, nested).filter(
        (chip) => chip.kind === "group",
      ),
    ).toMatchObject([
      { id: "group", field: "status" },
      { id: "subgroup", field: "region", clear: { type: "setSubgroup" } },
    ]);
    expect(
      applyAction(
        NESTED_DEF,
        nested,
        { type: "setSubgroup", field: null },
        contextOf(),
      ).group,
    ).toEqual(["status"]);
    expect(
      applyAction(
        NESTED_DEF,
        nested,
        { type: "setGroup", field: null },
        contextOf(),
      ).group,
    ).toEqual([]);
  });

  test("a filter the second level cannot follow keeps the first level alone", () => {
    const nested: QueryState = { ...BASE, group: ["status", "region"] };
    const next = applyAction(
      NESTED_DEF,
      nested,
      { type: "setFilter", filter: LATER },
      contextOf(),
    );
    expect(next.filters).toEqual([LATER]);
    expect(next.group).toEqual(["status"]);
    const kept = applyAction(
      NESTED_DEF,
      nested,
      {
        type: "setFilter",
        filter: { field: "status", op: "any_of", values: ["open"] },
      },
      contextOf(),
    );
    expect(kept.group).toEqual(["status", "region"]);
  });

  test("a sort the second level cannot follow is still available, and keeps the first level", () => {
    const nested: QueryState = { ...BASE, group: ["status", "region"] };
    expect(listAvailability(NESTED_DEF, nested, contextOf()).sorts).toContain(
      "total",
    );
    const sorted = applyAction(
      NESTED_DEF,
      nested,
      { type: "setSort", field: "total", direction: "asc" },
      contextOf(),
    );
    expect(sorted.sort[0].field).toBe("total");
    expect(sorted.group).toEqual(["status"]);
  });

  test("a leaf's query carries both values", () => {
    const nested: QueryState = { ...BASE, group: ["status", "region"] };
    expect(
      getGroupQuery(NESTED_DEF, nested, ["open", "north"]).filters,
    ).toEqual([
      { field: "status", op: "any_of", values: ["open"] },
      { field: "region", op: "any_of", values: ["north"] },
    ]);
    expect(getGroupQuery(NESTED_DEF, nested, ["open"]).filters).toEqual([
      { field: "status", op: "any_of", values: ["open"] },
    ]);
    expect(toGroupKey(["open"], 1)).toBe("open");
    expect(toGroupKey(["open"], 2)).toBe('["open"]');
    expect(toGroupKey(['["a","b"]'], 2)).not.toBe(toGroupKey(["a", "b"], 2));
    expect(toGroupKey(["open", "north"], 2)).toBe('["open","north"]');
  });

  test("a parent toggles its children and a leaf loads its own rows", async () => {
    const source = createMemorySource(NESTED_DEF, ROWS);
    const groupStore = createGroupStore(NESTED_DEF, source, {
      ...BASE,
      group: ["status", "region"],
    });
    groupStore.subscribe(() => undefined);
    await settle();
    const [open] = groupStore.getState().groups;
    expect(open.header.value).toBe("open");
    expect(open.children?.map((child) => child.header.value)).toEqual([
      "north",
      "south",
    ]);
    expect(open.children?.map((child) => child.header.count)).toEqual([4, 4]);
    const parent = toGroupKey(["open"], 2);
    expect(open.key).toBe(parent);
    groupStore.toggle(parent);
    await settle();
    const expanded = groupStore.getState().groups[0];
    expect(expanded.expanded).toBe(true);
    expect(expanded.rows).toEqual([]);
    const leaf = toGroupKey(["open", "north"], 2);
    groupStore.toggle(leaf);
    await settle();
    const north = groupStore.getState().groups[0].children?.[0];
    expect(north?.expanded).toBe(true);
    expect(north?.rows.map((row) => [row.status, row.region])).toEqual(
      Array.from({ length: 4 }, () => ["open", "north"]),
    );
    expect(north?.averages?.total).toBe((north?.header.sums?.total ?? 0) / 4);
    groupStore.toggle(parent);
    expect(groupStore.getState().groups[0].children?.[0].expanded).toBe(true);
  });
});

describe("averages", () => {
  test("an average is the sum over the rows, and none over no rows", () => {
    expect(getAverage(300, 4)).toBe(75);
    expect(getAverage(0, 0)).toBeNull();
    expect(listAverages({ total: 30, number: 3 }, 3)).toEqual({
      total: 10,
      number: 1,
    });
    expect(listAverages({ total: 0 }, 0)).toEqual({ total: null });
    expect(listAverages(null, 3)).toBeNull();
  });
});
