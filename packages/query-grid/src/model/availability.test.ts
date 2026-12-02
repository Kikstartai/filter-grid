import { describe, expect, test } from "bun:test";

import type { BaseFieldDef, IndexDef, IndexedGridDef } from "./grid-def.ts";
import { TEST_DEF } from "./grid-def.fixture.ts";
import {
  indexId,
  isOpIndexed,
  isQueryRunnable,
  listGridCapabilities,
} from "./indexes.ts";
import { withLiteralFilters } from "./literal-filters.ts";
import { createMemorySource } from "./memory-source.ts";
import {
  FILTER_OPS,
  isLiteralOp,
  listFieldOps,
  listIndexTypes,
  OPERATORS,
  type FilterOp,
  type IndexType,
} from "./operators.ts";
import {
  applyAction,
  createProbeFilter,
  defaultQuery,
  enumerateReachableStates,
  explainUnavailable,
  listAvailability,
  lockAvailability,
  type Availability,
} from "./query-actions.ts";
import type { QueryState } from "./query-state.ts";
import { createTestSource } from "./grid-def.fixture.ts";

const FIELDS: BaseFieldDef[] = [
  { key: "id", label: "ID", type: "id" },
  { key: "title", label: "Title", type: "text" },
  { key: "code", label: "Code", type: "text", nullable: true },
  { key: "amount", label: "Amount", type: "money" },
  { key: "created_at", label: "Created", type: "datetime" },
  {
    key: "status",
    label: "Status",
    type: "enum",
    nullable: true,
    options: [
      { value: "open", label: "Open" },
      { value: "done", label: "Done" },
    ],
  },
  { key: "tags", label: "Tags", type: "array", nullable: true },
];

const INDEXES: IndexDef[] = [
  { filter: [], sort: ["created_at"] },
  { filter: [], sort: ["amount", "created_at"] },
  { filter: ["status"], sort: ["created_at"] },
  { filter: ["code"], sort: ["created_at"] },
  { text: "title" },
  { array: "tags" },
];

const INDEXED = ["title", "code", "amount", "created_at", "status", "tags"];

const OFF: IndexedGridDef = {
  id: "off",
  fields: FIELDS,
  defaultSort: [{ field: "created_at", direction: "desc" }],
  searchFields: ["title"],
  totalFields: ["amount"],
  indexes: INDEXES,
};

const ON: IndexedGridDef = { ...OFF, id: "on", enforceIndexes: false };

const OFF_CAPABILITIES = listGridCapabilities(OFF);
const ON_CAPABILITIES = listGridCapabilities(ON);

function indexTypesOn(key: string): IndexType[] {
  const indexTypes: IndexType[] = [];
  for (const index of INDEXES) {
    if ("text" in index && index.text === key) {
      indexTypes.push("text");
    } else if ("array" in index && index.array === key) {
      indexTypes.push("array");
    } else if ("sort" in index) {
      if (index.filter.includes(key)) {
        indexTypes.push("filter");
      }
      if (index.sort[0] === key) {
        indexTypes.push("sort");
      }
    }
  }
  return [...new Set(indexTypes)];
}

function isAvailableOp(
  availability: Availability,
  key: string,
  op: FilterOp,
): boolean | undefined {
  return availability.filters[key]?.find((entry) => entry.op === op)?.available;
}

describe("the operator table is the audit of which index answers which operator", () => {
  test("each operator names the index indexTypes that answer it, and a negation names none", () => {
    expect(listIndexTypes("equals")).toEqual(["filter", "sort"]);
    expect(listIndexTypes("any_of")).toEqual(["filter", "array"]);
    expect(listIndexTypes("all_of")).toEqual(["array"]);
    expect(listIndexTypes("contains")).toEqual(["text"]);
    expect(listIndexTypes("between")).toEqual(["sort"]);
    expect(listIndexTypes("blank")).toEqual(["filter"]);
    for (const op of [
      "not_equals",
      "not_contains",
      "not_between",
      "none_of",
    ] as FilterOp[]) {
      expect(OPERATORS[op].indexTypes).toBeNull();
    }
  });

  test("each index has one identity", () => {
    expect(INDEXES.map(indexId)).toEqual([
      "|created_at",
      "|amount>created_at",
      "status|created_at",
      "code|created_at",
      "text:title",
      "array:tags",
    ]);
  });
});

describe("with indexes enforced (the default)", () => {
  const base = defaultQuery(OFF);
  const availability = listAvailability(OFF, base, OFF_CAPABILITIES);

  test("an operator is available on a field exactly when an index of one of its indexTypes names that field", () => {
    expect(Object.keys(availability.filters).sort()).toEqual(
      [...INDEXED].sort(),
    );
    for (const field of FIELDS.filter((item) => INDEXED.includes(item.key))) {
      const indexTypes = indexTypesOn(field.key);
      for (const op of listFieldOps(field)) {
        if (isLiteralOp(field, op)) {
          continue;
        }
        const expected = listIndexTypes(op).some((indexType) =>
          indexTypes.includes(indexType),
        );
        expect([field.key, op, isOpIndexed(OFF, field.key, op)]).toEqual([
          field.key,
          op,
          expected,
        ]);
        expect([
          field.key,
          op,
          isAvailableOp(availability, field.key, op),
        ]).toEqual([field.key, op, expected]);
      }
    }
  });

  test("every operator with no index indexType is unavailable on every field, with its reason", () => {
    const unindexed = FILTER_OPS.filter(
      (op) => OPERATORS[op].indexTypes === null,
    );
    for (const field of FIELDS) {
      for (const entry of availability.filters[field.key] ?? []) {
        if (unindexed.includes(entry.op)) {
          expect(entry.available).toBe(false);
          expect(entry.reason).toEqual({
            code: "filter_unindexed",
            field: field.key,
            op: entry.op,
          });
        }
      }
    }
  });

  test("a btree filter column answers equality, any of, blank and not blank, and not a range", () => {
    expect(isAvailableOp(availability, "code", "equals")).toBe(true);
    expect(isAvailableOp(availability, "code", "blank")).toBe(true);
    expect(isAvailableOp(availability, "code", "not_blank")).toBe(true);
    expect(isAvailableOp(availability, "status", "any_of")).toBe(true);
    expect(isAvailableOp(availability, "status", "blank")).toBe(true);
  });

  test("a sort index's first column answers equality and every range; a later column answers none", () => {
    for (const op of [
      "equals",
      "greater_than",
      "greater_or_equal",
      "less_than",
      "less_or_equal",
      "between",
    ] as FilterOp[]) {
      expect(isAvailableOp(availability, "amount", op)).toBe(true);
      expect(isAvailableOp(availability, "created_at", op)).toBe(true);
    }
    expect(
      isOpIndexed(
        { ...OFF, indexes: [{ filter: [], sort: ["created_at", "amount"] }] },
        "amount",
        "between",
      ),
    ).toBe(false);
  });

  test("a trigram index answers contains, starts with and ends with", () => {
    for (const op of ["contains", "starts_with", "ends_with"] as FilterOp[]) {
      expect(isAvailableOp(availability, "title", op)).toBe(true);
    }
    expect(isAvailableOp(availability, "title", "equals")).toBe(false);
    expect(isAvailableOp(availability, "code", "contains")).toBe(false);
  });

  test("a GIN array index answers any of and all of", () => {
    expect(isAvailableOp(availability, "tags", "any_of")).toBe(true);
    expect(isAvailableOp(availability, "tags", "all_of")).toBe(true);
    expect(isAvailableOp(availability, "tags", "blank")).toBe(false);
  });

  test("the lookup is per field and operator: a filter and a sort from different indexes are both available", () => {
    const sorted: QueryState = {
      ...base,
      sort: [{ field: "amount", direction: "asc" }],
    };
    const filtered = applyAction(
      OFF,
      sorted,
      {
        type: "setFilter",
        filter: { field: "title", op: "contains", value: "x" },
      },
      OFF_CAPABILITIES,
    );
    expect(filtered.filters).toEqual([
      { field: "title", op: "contains", value: "x" },
    ]);
    const ranged = applyAction(
      OFF,
      filtered,
      {
        type: "setFilter",
        filter: {
          field: "created_at",
          op: "greater_than",
          value: "2024-01-01",
        },
      },
      OFF_CAPABILITIES,
    );
    expect(ranged.filters).toHaveLength(2);
    expect(isQueryRunnable(OFF, ranged)).toBe(true);
  });

  test("a column sorts when it leads a sort index, and then-by follows a declared composite order one way", () => {
    expect(availability.sorts).toEqual(["amount", "created_at"]);
    const byAmount: QueryState = {
      ...base,
      sort: [{ field: "amount", direction: "asc" }],
    };
    expect(listAvailability(OFF, byAmount, OFF_CAPABILITIES).thenBy).toEqual([
      "created_at",
    ]);
    expect(availability.thenBy).toEqual([]);
    const mixed: QueryState = {
      ...base,
      sort: [
        { field: "amount", direction: "asc" },
        { field: "created_at", direction: "desc" },
      ],
    };
    expect(isQueryRunnable(OFF, mixed)).toBe(false);
    expect(
      explainUnavailable(
        base,
        { type: "sort", field: "title" },
        OFF_CAPABILITIES,
      ),
    ).toEqual({ code: "sort_unindexed", field: "title", op: null });
    expect(
      explainUnavailable(
        base,
        { type: "thenBy", field: "amount" },
        OFF_CAPABILITIES,
      ).code,
    ).toBe("then_by_unindexed");
  });

  test("a sort action on a column only a composite order leads brings the rest of the order", () => {
    const next = applyAction(
      OFF,
      base,
      { type: "setSort", field: "amount", direction: "desc" },
      OFF_CAPABILITIES,
    );
    expect(next.sort).toEqual([{ field: "amount", direction: "desc" }]);
  });

  test("Match any, the search, grouping, Exact count, totals and facets are unavailable, each with its reason", () => {
    const two: QueryState = {
      ...base,
      filters: [
        { field: "status", op: "any_of", values: ["open"] },
        { field: "code", op: "equals", value: "a" },
      ],
    };
    const shown = listAvailability(OFF, two, OFF_CAPABILITIES);
    expect(OFF_CAPABILITIES.combineOr).toBe(true);
    expect(shown.combineOr).toBe(false);
    expect(shown.search).toBe(false);
    expect(shown.groups).toEqual([]);
    expect(shown.exactCount).toBe(false);
    expect(shown.totals).toBe(false);
    expect(shown.facets).toBe(false);
    const codes = (
      [
        { type: "combine" },
        { type: "search" },
        { type: "group", field: "status" },
        { type: "subgroup", field: "status" },
        { type: "exactCount" },
        { type: "totals" },
        { type: "facets" },
      ] as const
    ).map((target) => explainUnavailable(two, target, OFF_CAPABILITIES).code);
    expect(codes).toEqual([
      "combine_unindexed",
      "search_unindexed",
      "group_unindexed",
      "group_unindexed",
      "count_unindexed",
      "totals_unindexed",
      "facets_unindexed",
    ]);
  });

  test("a query the indexes do not answer is not runnable, so a URL carrying one falls back", () => {
    const negated: QueryState = {
      ...base,
      filters: [{ field: "code", op: "not_equals", value: "a" }],
    };
    expect(OFF_CAPABILITIES.canRun(negated)).toBe(false);
    expect(OFF_CAPABILITIES.canRun({ ...base, search: "abc" })).toBe(false);
    expect(OFF_CAPABILITIES.canRun({ ...base, group: ["status"] })).toBe(false);
    expect(
      OFF_CAPABILITIES.canRun({
        ...base,
        combine: "or",
        filters: [
          { field: "code", op: "equals", value: "a" },
          { field: "status", op: "any_of", values: ["open"] },
        ],
      }),
    ).toBe(false);
  });

  test("a period and none of fixed values become index-answerable filters before the server sees them", () => {
    const source = withLiteralFilters(OFF, createTestSource(OFF_CAPABILITIES));
    const shown = listAvailability(OFF, base, source.capabilities);
    expect(isAvailableOp(shown, "created_at", "in_period")).toBe(true);
    expect(isAvailableOp(shown, "status", "none_of")).toBe(true);
  });

  test("every reachable control state is one the indexes answer", () => {
    const states = enumerateReachableStates(OFF, OFF_CAPABILITIES);
    expect(states.length).toBeGreaterThan(10);
    for (const state of states) {
      expect(isQueryRunnable(OFF, state)).toBe(true);
    }
  }, 60_000);
});

describe("with indexes not enforced", () => {
  const base = defaultQuery(ON);
  const availability = listAvailability(ON, base, ON_CAPABILITIES);

  test("a field an index declares offers every operator its indexType takes, negations included, and an undeclared field offers none", () => {
    expect(availability.filters.id).toBeUndefined();
    for (const field of FIELDS.filter((item) => INDEXED.includes(item.key))) {
      for (const op of listFieldOps(field)) {
        if (isLiteralOp(field, op)) {
          continue;
        }
        expect([
          field.key,
          op,
          isAvailableOp(availability, field.key, op),
        ]).toEqual([field.key, op, true]);
      }
    }
  });

  test("Match any, the search, grouping, Exact count, totals and facets are available", () => {
    const two = applyAction(
      ON,
      applyAction(
        ON,
        base,
        {
          type: "setFilter",
          filter: { field: "title", op: "not_contains", value: "x" },
        },
        ON_CAPABILITIES,
      ),
      {
        type: "setFilter",
        filter: { field: "amount", op: "not_between", min: "1", max: "2" },
      },
      ON_CAPABILITIES,
    );
    const shown = listAvailability(ON, two, ON_CAPABILITIES);
    expect(shown.combineOr).toBe(true);
    expect(shown.search).toBe(true);
    expect(shown.groups).toEqual(["title", "code", "status"]);
    expect(shown.exactCount && shown.totals && shown.facets).toBe(true);
    const anyOf = applyAction(
      ON,
      two,
      { type: "setCombine", combine: "or" },
      ON_CAPABILITIES,
    );
    const grouped = applyAction(
      ON,
      anyOf,
      { type: "setGroup", field: "status" },
      ON_CAPABILITIES,
    );
    expect(grouped.combine).toBe("or");
    expect(grouped.group).toEqual(["status"]);
    expect(
      applyAction(
        ON,
        grouped,
        { type: "setSubgroup", field: "code" },
        ON_CAPABILITIES,
      ).group,
    ).toEqual(["status", "code"]);
  });

  test("any non-null declared column sorts and then-sorts, in any direction, and the sort limit still holds", () => {
    expect(availability.sorts).toEqual(["title", "amount", "created_at"]);
    const mixed: QueryState = {
      ...base,
      sort: [
        { field: "title", direction: "asc" },
        { field: "amount", direction: "desc" },
      ],
    };
    expect(isQueryRunnable(ON, mixed)).toBe(true);
    const full: QueryState = {
      ...base,
      sort: [
        { field: "title", direction: "asc" },
        { field: "amount", direction: "asc" },
        { field: "created_at", direction: "asc" },
      ],
    };
    expect(
      explainUnavailable(full, { type: "thenBy", field: "id" }, ON_CAPABILITIES)
        .code,
    ).toBe("sort_limit");
  });

  test("a search keeps the sort", () => {
    const sorted: QueryState = {
      ...base,
      sort: [{ field: "amount", direction: "asc" }],
    };
    const searched = applyAction(
      ON,
      sorted,
      { type: "setSearch", value: "abc" },
      ON_CAPABILITIES,
    );
    expect(searched.search).toBe("abc");
    expect(searched.sort).toEqual(sorted.sort);
  });
});

describe("a client grid", () => {
  test("allows every operation whatever the def's switch says, and sorts every column", () => {
    const source = createMemorySource(OFF, []);
    expect(source.capabilities.enforcesIndexes).toBe(false);
    const availability = listAvailability(
      OFF,
      defaultQuery(OFF),
      source.capabilities,
    );
    expect(availability.combineOr).toBe(true);
    expect(availability.sorts).toEqual(FIELDS.map((field) => field.key));
    expect(availability.filters.code.every((entry) => entry.available)).toBe(
      true,
    );
  });

  test("a server grid with no indexes offers nothing to filter or sort by, whichever way it enforces", () => {
    for (const enforceIndexes of [true, false]) {
      const capabilities = listGridCapabilities({
        ...TEST_DEF,
        enforceIndexes,
        indexes: [],
      });
      expect(capabilities.filterOps).toEqual({});
      expect(capabilities.sortFields).toEqual([]);
      const probe = createProbeFilter(TEST_DEF.fields[6], "not_contains");
      expect(
        capabilities.canRun({ ...defaultQuery(TEST_DEF), filters: [probe] }),
      ).toBe(false);
    }
  });
});

describe("Edit mode", () => {
  test("every query control is unavailable with the edit_mode reason, while the summaries keep theirs", () => {
    const source = createMemorySource(TEST_DEF, []);
    const query = defaultQuery(TEST_DEF);
    const open = listAvailability(TEST_DEF, query, source.capabilities);
    const locked = lockAvailability(open);
    const entries = Object.values(locked.filters).flat();
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.every((entry) => !entry.available)).toBe(true);
    expect(entries.every((entry) => entry.reason?.code === "edit_mode")).toBe(
      true,
    );
    expect(locked).toMatchObject({
      sorts: [],
      thenBy: [],
      groups: [],
      subgroups: [],
      combineOr: false,
      search: false,
      exactCount: open.exactCount,
      totals: open.totals,
      facets: open.facets,
    });
    for (const target of [
      { type: "search" },
      { type: "sort", field: TEST_DEF.defaultSort[0].field },
      { type: "combine" },
    ] as const) {
      expect(
        explainUnavailable(query, target, source.capabilities, true).code,
      ).toBe("edit_mode");
    }
    expect(
      explainUnavailable(query, { type: "totals" }, source.capabilities, true)
        .code,
    ).not.toBe("edit_mode");
  });
});
