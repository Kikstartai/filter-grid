import { describe, expect, test } from "bun:test";

import type { GridRow, BaseGridDef } from "./grid-def.ts";
import type { QueryState } from "./query-state.ts";
import { listFilterChips } from "./chips.ts";
import { settle, TEST_DEF, TEST_FORMAT } from "./grid-def.fixture.ts";
import { createGroupStore, getGroupQuery, toGroupKey } from "./groups.ts";
import { listGridCapabilities } from "./capabilities.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";
import {
  applyAction,
  defaultQuery,
  listAvailability,
} from "./query-actions.ts";
import { decodeQuery, encodeQuery } from "./query-url.ts";
import { validateQueryValues } from "./query-validate.ts";
import { createQueryStore } from "./query-store.ts";
import { SourceError } from "./problems.ts";

const NESTED_DEF: BaseGridDef = {
  ...TEST_DEF,
};
const NESTED = listGridCapabilities(NESTED_DEF);
const BASE = defaultQuery(NESTED_DEF);
const LATER = {
  field: "created_at",
  op: "gte",
  value: "2026-01-03T00:00:00.000Z",
} as const;

function contextOf(capabilities = NESTED) {
  return capabilities;
}

const ROWS: GridRow[] = Array.from({ length: 12 }, (_, index) => ({
  id: `00000000-0000-7000-8000-0000000000${String(index).padStart(2, "0")}`,
  number: index,
  created_at: new Date(Date.UTC(2026, 0, 1 + index)).toISOString(),
  total: (index + 1) * 100,
  status: index % 3 === 0 ? "done" : "open",
  region: index % 2 === 0 ? "north" : "south",
  name: `Name ${index}`,
  note: null,
}));

describe("nested group levels", () => {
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

  test("three levels round-trip through the URL and the store, and a fourth is refused", () => {
    const three: QueryState = { ...BASE, group: ["status", "region", "name"] };
    const params = encodeQuery(NESTED_DEF, three);
    expect(params.get("group")).toBe("status,region,name");
    expect(decodeQuery(NESTED_DEF, params)).toEqual(three);
    expect(validateQueryValues(NESTED_DEF, three)).toBeNull();
    expect(NESTED.allows(three)).toBe(true);
    expect(
      createQueryStore(NESTED_DEF, NESTED, three).getQuery().group,
    ).toEqual(["status", "region", "name"]);
    const four: QueryState = {
      ...BASE,
      group: ["status", "region", "name", "note"],
    };
    expect(validateQueryValues(NESTED_DEF, four)).toEqual({
      code: "invalid_value",
      params: { field: "group" },
    });
    expect(NESTED.allows(four)).toBe(false);
    expect(createQueryStore(NESTED_DEF, NESTED, four).getQuery().group).toEqual(
      [],
    );
  });

  test("a repeated level and an unknown field are refused", () => {
    expect(
      validateQueryValues(NESTED_DEF, { ...BASE, group: ["status", "status"] }),
    ).toEqual({ code: "invalid_value", params: { field: "status" } });
    expect(
      validateQueryValues(NESTED_DEF, { ...BASE, group: ["status", "nope"] }),
    ).toEqual({ code: "unknown_field", params: { field: "nope" } });
  });

  test("any two group fields nest, under any filter or sort", () => {
    expect(NESTED.groupFields).toEqual(["status", "region", "name", "note"]);
    expect(NESTED.allows({ ...BASE, group: ["status", "region"] })).toBe(true);
    expect(
      NESTED.allows({
        ...BASE,
        group: ["status", "region"],
        filters: [LATER],
        sort: [{ field: "total", direction: "asc" }],
      }),
    ).toBe(true);
  });

  test("the second select is available, then unavailable with its reason, then cleared", () => {
    const grouped: QueryState = { ...BASE, group: ["status"] };
    expect(
      listAvailability(NESTED_DEF, grouped, contextOf()).subgroups,
    ).toEqual([["region", "name", "note"]]);
    expect(listAvailability(NESTED_DEF, BASE, contextOf()).subgroups).toEqual(
      [],
    );
    const filtered = { ...grouped, filters: [LATER] };
    expect(
      listAvailability(NESTED_DEF, filtered, contextOf()).subgroups,
    ).toEqual([["region", "name", "note"]]);
    const nested = applyAction(
      NESTED_DEF,
      grouped,
      { type: "setSubgroup", field: "region", level: 1 },
      contextOf(),
    );
    expect(nested.group).toEqual(["status", "region"]);
    expect(
      listFilterChips(NESTED_DEF, nested, TEST_FORMAT).filter(
        (chip) => chip.type === "group",
      ),
    ).toMatchObject([
      { id: "group", field: "status" },
      {
        id: "subgroup-1",
        field: "region",
        clear: { type: "setSubgroup", level: 1 },
      },
    ]);
    expect(
      applyAction(
        NESTED_DEF,
        nested,
        { type: "setSubgroup", field: null, level: 1 },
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

  test("a filter or a sort keeps both levels", () => {
    const nested: QueryState = { ...BASE, group: ["status", "region"] };
    const next = applyAction(
      NESTED_DEF,
      nested,
      { type: "setFilter", filter: LATER },
      contextOf(),
    );
    expect(next.filters).toEqual([LATER]);
    expect(next.group).toEqual(["status", "region"]);
    const sorted = applyAction(
      NESTED_DEF,
      nested,
      { type: "setSort", field: "total", direction: "asc" },
      contextOf(),
    );
    expect(sorted.sort[0].field).toBe("total");
    expect(sorted.group).toEqual(["status", "region"]);
  });

  test("a leaf's query carries both values", () => {
    const nested: QueryState = { ...BASE, group: ["status", "region"] };
    expect(
      getGroupQuery(NESTED_DEF, nested, ["open", "north"]).filters,
    ).toEqual([
      { field: "status", op: "in", values: ["open"] },
      { field: "region", op: "in", values: ["north"] },
    ]);
    expect(getGroupQuery(NESTED_DEF, nested, ["open"]).filters).toEqual([
      { field: "status", op: "in", values: ["open"] },
    ]);
    expect(toGroupKey(["open"], 1)).toBe("open");
    expect(toGroupKey(["open"], 2)).toBe('["open"]');
    expect(toGroupKey(['["a","b"]'], 2)).not.toBe(toGroupKey(["a", "b"], 2));
    expect(toGroupKey(["open", "north"], 2)).toBe('["open","north"]');
  });

  test("a parent loads its children with one request on expand, keeps them collapsed, and a leaf loads its own rows", async () => {
    const source = createMemoryDataSource(NESTED_DEF, ROWS);
    const asked: QueryState[] = [];
    const fetchGroups = source.fetchGroups;
    source.fetchGroups = (query, signal) => {
      asked.push(query);
      return fetchGroups(query, signal);
    };
    const groupStore = createGroupStore(NESTED_DEF, source, {
      ...BASE,
      group: ["status", "region"],
    });
    groupStore.subscribe(() => undefined);
    await settle();
    expect(asked.map((query) => query.group)).toEqual([["status", "region"]]);
    const [open] = groupStore.getState().groups;
    expect(open.header.value).toBe("open");
    expect(open.children).toBeNull();
    const parent = toGroupKey(["open"], 2);
    expect(open.key).toBe(parent);
    groupStore.toggle(parent);
    expect(groupStore.getState().groups[0].status).toBe("loading");
    await settle();
    expect(asked[1].group).toEqual(["region"]);
    expect(asked[1].filters).toEqual([
      { field: "status", op: "in", values: ["open"] },
    ]);
    const expanded = groupStore.getState().groups[0];
    expect(expanded.expanded).toBe(true);
    expect(expanded.status).toBe("idle");
    expect(expanded.truncated).toBe(false);
    expect(expanded.rows).toEqual([]);
    expect(expanded.children?.map((child) => child.header.value)).toEqual([
      "north",
      "south",
    ]);
    expect(expanded.children?.map((child) => child.header.count)).toEqual([
      4, 4,
    ]);
    const leaf = toGroupKey(["open", "north"], 2);
    groupStore.toggle(leaf);
    await settle();
    const north = groupStore.getState().groups[0].children?.[0];
    expect(north?.expanded).toBe(true);
    expect(north?.rows.map((row) => [row.status, row.region])).toEqual(
      Array.from({ length: 4 }, () => ["open", "north"]),
    );
    groupStore.toggle(parent);
    groupStore.toggle(parent);
    await settle();
    expect(asked).toHaveLength(2);
    expect(groupStore.getState().groups[0].children?.[0].expanded).toBe(true);
  });

  test("collapsing and reopening a parent while its children load asks once", async () => {
    const source = createMemoryDataSource(NESTED_DEF, ROWS);
    const asked: QueryState[] = [];
    const fetchGroups = source.fetchGroups;
    source.fetchGroups = (query, signal) => {
      asked.push(query);
      return fetchGroups(query, signal);
    };
    const groupStore = createGroupStore(NESTED_DEF, source, {
      ...BASE,
      group: ["status", "region"],
    });
    groupStore.subscribe(() => undefined);
    await settle();
    const parent = toGroupKey(["open"], 2);
    groupStore.toggle(parent);
    groupStore.toggle(parent);
    groupStore.toggle(parent);
    await settle();
    expect(asked).toHaveLength(2);
    const open = groupStore.getState().groups[0];
    expect(open.expanded).toBe(true);
    expect(open.children).toHaveLength(2);
  });

  test("a parent whose child request was dropped with its last reader asks again on the next open", async () => {
    const source = createMemoryDataSource(NESTED_DEF, ROWS);
    const asked: QueryState[] = [];
    const fetchGroups = source.fetchGroups;
    source.fetchGroups = (query, signal) => {
      asked.push(query);
      return fetchGroups(query, signal);
    };
    const groupStore = createGroupStore(NESTED_DEF, source, {
      ...BASE,
      group: ["status", "region"],
    });
    const leave = groupStore.subscribe(() => undefined);
    await settle();
    const parent = toGroupKey(["open"], 2);
    groupStore.toggle(parent);
    leave();
    await settle();
    groupStore.subscribe(() => undefined);
    groupStore.toggle(parent);
    groupStore.toggle(parent);
    await settle();
    expect(asked).toHaveLength(3);
    expect(groupStore.getState().groups[0].children).toHaveLength(2);
  });

  test("a child level carries its own truncation, and a refused expand shows on the parent", async () => {
    const source = createMemoryDataSource(NESTED_DEF, ROWS);
    const fetchGroups = source.fetchGroups;
    source.fetchGroups = async (query, signal) => {
      if (query.group[0] === "region") {
        return { groups: [], truncated: true };
      }
      return fetchGroups(query, signal);
    };
    const groupStore = createGroupStore(NESTED_DEF, source, {
      ...BASE,
      group: ["status", "region"],
    });
    groupStore.subscribe(() => undefined);
    await settle();
    groupStore.toggle(toGroupKey(["open"], 2));
    await settle();
    expect(groupStore.getState().groups[0].truncated).toBe(true);
    expect(groupStore.getState().truncated).toBe(false);
    source.fetchGroups = async () => {
      throw new SourceError("query_timeout");
    };
    groupStore.toggle(toGroupKey(["done"], 2));
    await settle();
    const done = groupStore.getState().groups[1];
    expect(done.status).toBe("error");
    expect(done.error).toEqual({ code: "query_timeout", params: {} });
  });

  test("a third level is picked under the second, and None at a level drops the levels under it", () => {
    const two: QueryState = { ...BASE, group: ["status", "region"] };
    const availability = listAvailability(NESTED_DEF, two, contextOf());
    expect(availability.subgroups).toEqual([
      ["region", "name", "note"],
      ["name", "note"],
    ]);
    const three = applyAction(
      NESTED_DEF,
      two,
      { type: "setSubgroup", field: "name", level: 2 },
      contextOf(),
    );
    expect(three.group).toEqual(["status", "region", "name"]);
    expect(
      listAvailability(NESTED_DEF, three, contextOf()).subgroups,
    ).toHaveLength(2);
    expect(
      applyAction(
        NESTED_DEF,
        three,
        { type: "setSubgroup", field: "note", level: 1 },
        contextOf(),
      ).group,
    ).toEqual(["status", "note", "name"]);
    expect(
      applyAction(
        NESTED_DEF,
        three,
        { type: "setSubgroup", field: null, level: 1 },
        contextOf(),
      ).group,
    ).toEqual(["status"]);
    expect(
      applyAction(
        NESTED_DEF,
        { ...BASE, group: ["status"] },
        { type: "setSubgroup", field: "name", level: 2 },
        contextOf(),
      ).group,
    ).toEqual(["status"]);
    expect(
      listFilterChips(NESTED_DEF, three, TEST_FORMAT)
        .filter((chip) => chip.type === "group")
        .map((chip) => chip.id),
    ).toEqual(["group", "subgroup-1", "subgroup-2"]);
  });

  test("three levels expand one request at a time down to a leaf's rows", async () => {
    const source = createMemoryDataSource(NESTED_DEF, ROWS);
    const asked: QueryState[] = [];
    const fetchGroups = source.fetchGroups;
    source.fetchGroups = (query, signal) => {
      asked.push(query);
      return fetchGroups(query, signal);
    };
    const pages: QueryState[] = [];
    const fetchPage = source.fetchPage;
    source.fetchPage = (query, size, signal) => {
      pages.push(query);
      return fetchPage(query, size, signal);
    };
    const groupStore = createGroupStore(NESTED_DEF, source, {
      ...BASE,
      group: ["status", "region", "name"],
    });
    groupStore.subscribe(() => undefined);
    await settle();
    expect(asked).toHaveLength(1);
    groupStore.toggle(toGroupKey(["open"], 3));
    await settle();
    expect(asked).toHaveLength(2);
    expect(asked[1].group).toEqual(["region", "name"]);
    groupStore.toggle(toGroupKey(["open", "north"], 3));
    await settle();
    expect(asked).toHaveLength(3);
    expect(asked[2].group).toEqual(["name"]);
    expect(asked[2].filters).toEqual([
      { field: "status", op: "in", values: ["open"] },
      { field: "region", op: "in", values: ["north"] },
    ]);
    const north = groupStore.getState().groups[0].children?.[0];
    const [leaf] = north?.children ?? [];
    expect(leaf.path).toHaveLength(3);
    expect(pages).toHaveLength(0);
    groupStore.toggle(leaf.key);
    await settle();
    expect(asked).toHaveLength(3);
    expect(pages).toHaveLength(1);
    const loaded = groupStore.getState().groups[0].children?.[0].children?.[0];
    expect(loaded?.rows).toHaveLength(1);
    expect(loaded?.rows[0].name).toBe(leaf.header.value);
  });
});
