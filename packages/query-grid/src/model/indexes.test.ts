import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import {
  SORT_MAX,
  withThenBy,
  type Filter,
  type QueryState,
} from "./query-state.ts";
import { TEST_DEF, TEST_INDEXES } from "./grid-def.fixture.ts";
import {
  listSortIndexes,
  type BaseFieldDef,
  type IndexedGridDef,
  type SortState,
} from "./grid-def.ts";
import { createHttpSource } from "./http-source.ts";
import {
  getIndex,
  gridDefCapabilities,
  hasFilterOps,
  hasValidThenBy,
  indexId,
  isGroupField,
  isAggregateQuery,
  isGroupNarrowed,
  isOverlapField,
  isQueryIndexed,
  isTextField,
  listFilterOps,
  listGroupFields,
  listSortFields,
  listSortOrders,
  listThenByFields,
  planQuery,
  withoutFilters,
} from "./indexes.ts";
import {
  FILTER_OPS,
  listIndexKinds,
  OPERATORS,
  type FilterOp,
} from "./operators.ts";
import { defaultQuery } from "./query-actions.ts";
import {
  arbitraryIndexes,
  arbitraryQuery,
  FC_PARAMS,
  FC_TIMEOUT,
  WIDE_DEF,
} from "./query.fixture.ts";

const INDEXES = TEST_INDEXES;
const DEF: IndexedGridDef = { ...TEST_DEF, indexes: INDEXES };
const SORTS = listSortIndexes(INDEXES);
const BASE: QueryState = defaultQuery(TEST_DEF);

describe("getIndex", () => {
  test("the filter set must match exactly", () => {
    expect(getIndex(DEF, BASE)).toEqual(SORTS[0]);
    expect(
      getIndex(DEF, {
        ...BASE,
        filters: [
          { field: "status", op: "any_of", values: ["open"] },
          { field: "region", op: "any_of", values: ["north"] },
        ],
      }),
    ).toBeNull();
  });

  test("a range on a number or date sort is answered by every index on that sort, with no flag", () => {
    const range: Filter = {
      field: "created_at",
      op: "greater_or_equal",
      value: "2026-01-01",
    };
    expect(getIndex(DEF, { ...BASE, filters: [range] })).toEqual(SORTS[0]);
    expect(
      getIndex(DEF, {
        ...BASE,
        filters: [{ field: "status", op: "any_of", values: ["open"] }, range],
      }),
    ).toEqual(SORTS[2]);
    expect(
      getIndex(DEF, {
        ...BASE,
        sort: { field: "total", direction: "asc" },
        filters: [range],
      }),
    ).toBeNull();
  });

  test("a text sort is never a range", () => {
    const def: IndexedGridDef = {
      ...TEST_DEF,
      defaultSort: { field: "name", direction: "asc" },
      indexes: [{ filter: [], sort: ["name"] }],
    };
    const query: QueryState = {
      ...defaultQuery(def),
      filters: [{ field: "name", op: "equals", value: "abc" }],
    };
    expect(getIndex(def, defaultQuery(def))).toEqual({
      filter: [],
      sort: ["name"],
    });
    expect(getIndex(def, query)).toBeNull();
    expect(planQuery(def, query)?.narrowed).toBe(true);
  });

  test("any of always takes several values of one field on the same index", () => {
    const several: QueryState = {
      ...BASE,
      filters: [{ field: "status", op: "any_of", values: ["open", "done"] }],
    };
    expect(getIndex(DEF, several)).toEqual(SORTS[2]);
    expect(gridDefCapabilities(DEF).canRun(several)).toBe(true);
  });

  test("a search combines with equality filters on indexed fields, and with no range", () => {
    const search = { ...BASE, search: "abc" };
    expect(isQueryIndexed(DEF, search)).toBe(true);
    expect(isQueryIndexed({ ...DEF, search: [] }, search)).toBe(false);
    expect(
      isQueryIndexed(DEF, {
        ...search,
        filters: [
          { field: "status", op: "any_of", values: ["open", "done"] },
          { field: "region", op: "any_of", values: ["north"] },
        ],
      }),
    ).toBe(true);
    expect(
      isQueryIndexed(DEF, {
        ...search,
        filters: [{ field: "name", op: "equals", value: "x" }],
      }),
    ).toBe(false);
    expect(
      isQueryIndexed(DEF, {
        ...search,
        filters: [
          { field: "created_at", op: "greater_or_equal", value: "2026-01-01" },
        ],
      }),
    ).toBe(false);
  });
});

describe("indexId", () => {
  test("a sort index is its filter set and its sort order; a text or array index is its column", () => {
    expect(
      indexId({ filter: ["status", "region"], sort: ["total", "id"] }),
    ).toBe("region+status|total>id");
    expect(indexId({ text: "name" })).toBe("text:name");
    expect(indexId({ array: "tags" })).toBe("array:tags");
  });
});

describe("listIndexKinds", () => {
  test("each operator names the kinds of index that answer it", () => {
    expect(listIndexKinds("equals")).toEqual(["filter", "sort"]);
    expect(listIndexKinds("contains")).toEqual(["text"]);
    expect(listIndexKinds("starts_with")).toEqual(["text"]);
    expect(listIndexKinds("ends_with")).toEqual(["text"]);
    expect(listIndexKinds("between")).toEqual(["sort"]);
    expect(listIndexKinds("in_period")).toEqual(["sort"]);
    expect(listIndexKinds("any_of")).toEqual(["filter", "array"]);
    expect(listIndexKinds("all_of")).toEqual(["array"]);
    expect(listIndexKinds("blank")).toEqual(["filter"]);
    expect(listIndexKinds("not_blank")).toEqual(["filter"]);
    const unanswered: FilterOp[] = [
      "not_equals",
      "not_contains",
      "not_between",
      "none_of",
    ];
    for (const op of unanswered) {
      expect(OPERATORS[op].index).toBeNull();
      expect(listIndexKinds(op)).toEqual([]);
    }
  });
});

describe("the HTTP source", () => {
  test("it builds its capabilities from the def's own indexes and facet", () => {
    const source = createHttpSource(DEF, "/things");
    expect(source.capabilities.holdsAllRows).toBe(false);
    expect(source.capabilities.sortFields).toEqual(["created_at", "total"]);
    expect(source.capabilities.isFacetCountExact(BASE, "status")).toBe(true);
    expect(
      source.capabilities.canRun({
        ...BASE,
        filters: [{ field: "region", op: "any_of", values: ["north"] }],
        sort: { field: "total", direction: "asc" },
      }),
    ).toBe(false);
  });
});

describe("gridDefCapabilities", () => {
  const caps = gridDefCapabilities(DEF);

  test("they are the indexes, read once", () => {
    expect(caps.searchIsOrdered).toBe(false);
    const compared: FilterOp[] = [
      "equals",
      "not_equals",
      "greater_than",
      "greater_or_equal",
      "less_than",
      "less_or_equal",
      "between",
      "not_between",
    ];
    const text: FilterOp[] = [
      "equals",
      "not_equals",
      "contains",
      "not_contains",
      "starts_with",
      "ends_with",
    ];
    expect(caps.filterOps).toEqual({
      number: compared,
      created_at: compared,
      total: compared,
      status: ["any_of"],
      region: ["any_of"],
      name: text,
      note: [...text, "blank", "not_blank"],
    });
    expect(caps.sortFields).toEqual(["created_at", "total"]);
    expect(caps.searchFields).toEqual(["name", "number"]);
  });

  test("a query is answerable exactly when an index matches it", () => {
    const undeclared: QueryState = {
      ...BASE,
      filters: [{ field: "region", op: "any_of", values: ["north"] }],
      sort: { field: "total", direction: "asc" },
    };
    expect(caps.canRun(BASE)).toBe(true);
    expect(caps.canRun(undeclared)).toBe(false);
    expect(getIndex(DEF, undeclared)).toBeNull();
  });

  test("facet counts show only while the facet is the only filter", () => {
    expect(caps.isFacetCountExact(BASE, "status")).toBe(true);
    expect(
      caps.isFacetCountExact(
        {
          ...BASE,
          filters: [{ field: "status", op: "any_of", values: ["open"] }],
        },
        "status",
      ),
    ).toBe(true);
    expect(
      caps.isFacetCountExact(
        {
          ...BASE,
          filters: [{ field: "region", op: "any_of", values: ["north"] }],
        },
        "status",
      ),
    ).toBe(false);
    expect(
      gridDefCapabilities({ ...DEF, aggregateBy: undefined }).isFacetCountExact(
        BASE,
        "status",
      ),
    ).toBe(false);
    expect(caps.isFacetCountExact(BASE, "region")).toBe(false);
  });
});

const WIDE_KEYS = WIDE_DEF.fields.map((field) => field.key);

const arbitraryFields = fc
  .subarray(WIDE_DEF.fields)
  .chain((fields) =>
    fc.tuple(
      ...fields.map((field) =>
        fc.boolean().map((nullable) => ({ ...field, nullable })),
      ),
    ),
  );

const arbitrarySortState: fc.Arbitrary<SortState> = fc.record({
  field: fc.constantFrom(...WIDE_KEYS),
  direction: fc.constantFrom("asc" as const, "desc" as const),
});

const arbitraryFilterOps = fc.dictionary(
  fc.constantFrom(...WIDE_KEYS),
  fc.subarray(FILTER_OPS),
);

describe("index helper properties", () => {
  test(
    "the sort fields are the first column of each sort index, once each, in order",
    () => {
      fc.assert(
        fc.property(arbitraryIndexes, (indexes) => {
          const firsts = listSortIndexes(indexes).map((index) => index.sort[0]);
          expect(listSortFields(indexes)).toEqual([...new Set(firsts)]);
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "the sort orders are the sort indexes of more than one column, once each",
    () => {
      fc.assert(
        fc.property(arbitraryIndexes, (indexes) => {
          const orders = listSortOrders(indexes).map((order) =>
            order.join(">"),
          );
          const expected = listSortIndexes(indexes)
            .filter((index) => index.sort.length > 1)
            .map((index) => index.sort.join(">"));
          expect(new Set(orders).size).toBe(orders.length);
          expect([...orders].sort()).toEqual([...new Set(expected)].sort());
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "a further sort is any field with a value in every row, never an array or the key",
    () => {
      fc.assert(
        fc.property(arbitraryFields, (fields) => {
          expect(listThenByFields(fields)).toEqual(
            fields
              .filter(
                (field) =>
                  !field.nullable &&
                  field.type !== "array" &&
                  field.key !== "id",
              )
              .map((field) => field.key),
          );
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "further sorts are valid when there are at most three distinct sorts and each further one is allowed",
    () => {
      fc.assert(
        fc.property(
          arbitrarySortState,
          fc.array(arbitrarySortState, { maxLength: 4 }),
          fc.subarray(WIDE_KEYS),
          (sort, thenBy, allowed) => {
            const query = withThenBy({ ...BASE, sort }, thenBy);
            const keys = [sort, ...thenBy].map((item) => item.field);
            expect(hasValidThenBy(query, allowed)).toBe(
              keys.length <= SORT_MAX &&
                new Set(keys).size === keys.length &&
                keys.slice(1).every((key) => allowed.includes(key)),
            );
          },
        ),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "the group fields are the equality fields in the def's order, never a bare id or a list",
    () => {
      fc.assert(
        fc.property(fc.subarray(WIDE_KEYS), (equals) => {
          const groups = listGroupFields(WIDE_DEF.fields, equals);
          expect(groups).toEqual(
            WIDE_KEYS.filter(
              (key) => equals.includes(key) && key !== "id" && key !== "tags",
            ),
          );
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "a query without filters keeps its sorts and search, and losing them again changes nothing",
    () => {
      fc.assert(
        fc.property(arbitraryQuery, (query) => {
          const bare = withoutFilters(query);
          expect(withoutFilters(bare)).toEqual(bare);
          expect(bare).toEqual({
            ...query,
            filters: [],
            combine: "and",
            group: null,
            cursor: null,
          });
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "a query has its filter operators exactly when each filter's operator is listed for its field, and dropping a filter keeps that",
    () => {
      fc.assert(
        fc.property(arbitraryFilterOps, arbitraryQuery, (filterOps, query) => {
          const has = hasFilterOps(filterOps, query);
          expect(has).toBe(
            query.filters.every(
              (filter) => filterOps[filter.field]?.includes(filter.op) ?? false,
            ),
          );
          if (has && query.filters.length > 0) {
            const fewer = { ...query, filters: query.filters.slice(1) };
            expect(hasFilterOps(filterOps, fewer)).toBe(true);
          }
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});

describe("what a field takes", () => {
  const field = (patch: Partial<BaseFieldDef>): BaseFieldDef => ({
    key: "k",
    label: "K",
    type: "text",
    ...patch,
  });

  test("an id groups only through a lookup, a list never groups, text is text, an array overlaps", () => {
    expect(isGroupField(field({ type: "id" }))).toBe(false);
    expect(
      isGroupField(field({ type: "id", lookup: { labelField: "name" } })),
    ).toBe(true);
    expect(isGroupField(field({ type: "enum" }))).toBe(true);
    expect(isGroupField(field({ type: "array" }))).toBe(false);
    expect(isTextField(field({}))).toBe(true);
    expect(isTextField(field({ type: "text", options: [] }))).toBe(false);
    expect(isOverlapField(field({ type: "array" }))).toBe(true);
    expect(isOverlapField(field({}))).toBe(false);
  });

  test("a group narrows unless the aggregate is by its field", () => {
    const by = ["status", "region"];
    expect(isGroupNarrowed(["status"], { ...BASE, group: "region" })).toBe(
      true,
    );
    expect(isGroupNarrowed(by, { ...BASE, group: "region" })).toBe(false);
    expect(isGroupNarrowed(by, { ...BASE, group: "status" })).toBe(false);
    expect(isGroupNarrowed(by, { ...BASE, group: "name" })).toBe(true);
    expect(isGroupNarrowed(by, BASE)).toBe(false);
    expect(isGroupNarrowed([], { ...BASE, group: "status" })).toBe(true);
  });

  test("an aggregate query picks plain values of aggregated fields only", () => {
    const by = ["status", "region"];
    const both: QueryState = {
      ...BASE,
      filters: [
        { field: "status", op: "any_of", values: ["open", "done"] },
        { field: "region", op: "any_of", values: ["north"] },
      ],
    };
    expect(isAggregateQuery(by, BASE)).toBe(true);
    expect(isAggregateQuery(by, both)).toBe(true);
    expect(isAggregateQuery(["status"], both)).toBe(false);
    expect(isAggregateQuery([], BASE)).toBe(false);
    expect(isAggregateQuery(by, { ...both, combine: "or" })).toBe(false);
    expect(isAggregateQuery(by, { ...both, search: "x" })).toBe(false);
    expect(
      isAggregateQuery(by, {
        ...BASE,
        filters: [{ field: "region", op: "any_of", values: [null] }],
      }),
    ).toBe(false);
    expect(
      isAggregateQuery(by, {
        ...BASE,
        filters: [{ field: "name", op: "any_of", values: ["x"] }],
      }),
    ).toBe(false);
  });

  test("the filter operators come from the indexes", () => {
    const ops = listFilterOps(DEF);
    expect(ops.status).toEqual(["any_of"]);
    expect(ops.total).toContain("between");
    expect(ops.note).toContain("blank");
    expect(Object.hasOwn(ops, "id")).toBe(false);
  });
});
