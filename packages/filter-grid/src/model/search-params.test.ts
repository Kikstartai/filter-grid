import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import type { LanesQuery, RowsQuery } from "./data-source.ts";
import { getFilterValueType } from "./operators.ts";
import { SourceError } from "./problems.ts";
import type { QueryState } from "./query-state.ts";
import {
  arbitraryQuery,
  arbitraryText,
  FC_PARAMS,
  FC_TIMEOUT,
  WIDE_DEF,
} from "./query.fixture.ts";
import {
  searchParamsToLanesQuery,
  searchParamsToOptionsQuery,
  searchParamsToRowsQuery,
  lanesQueryToSearchParams,
  optionsQueryToSearchParams,
  rowsQueryToSearchParams,
} from "./search-params.ts";

const BASE: QueryState = {
  filters: [],
  combine: "and",
  search: null,
  sort: [{ field: "created_at", direction: "desc" }],
  group: [],
  cursor: null,
};

// A request reaches a source with its periods already resolved, so the round trip is over literal queries.
const arbitraryLiteralQuery = arbitraryQuery.map((query) => ({
  ...query,
  filters: query.filters.filter(
    (filter) => getFilterValueType(filter.op) !== "period",
  ),
}));

const arbitraryLimit = fc.integer({ min: 0, max: 1000 });

const arbitraryRowsRequest: fc.Arbitrary<RowsQuery> = fc
  .record(
    {
      query: arbitraryLiteralQuery,
      limit: arbitraryLimit,
      includeCount: fc.boolean(),
      includeTotals: fc.boolean(),
    },
    { requiredKeys: ["query", "limit"] },
  )
  .map(({ query, ...rest }) => ({ ...query, ...rest }));

const arbitraryLanesRequest: fc.Arbitrary<LanesQuery> = fc
  .record(
    {
      query: arbitraryLiteralQuery,
      lanes: fc.array(arbitraryText),
      limit: arbitraryLimit,
      includeCounts: fc.boolean(),
      includeTransitions: fc.boolean(),
    },
    { requiredKeys: ["query", "lanes", "limit"] },
  )
  .map(({ query, ...rest }) => ({ ...query, ...rest }));

const arbitraryOptionsRequest = fc.record({
  field: arbitraryText,
  search: fc.record(
    { query: arbitraryText, values: fc.array(arbitraryText) },
    { requiredKeys: [] },
  ),
});

describe("a query in a URL", () => {
  test(
    "a getRows request reads back as it was written",
    () => {
      fc.assert(
        fc.property(arbitraryRowsRequest, (request) => {
          expect(
            searchParamsToRowsQuery(WIDE_DEF, rowsQueryToSearchParams(request)),
          ).toStrictEqual(request);
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "a getLanes request reads back as it was written",
    () => {
      fc.assert(
        fc.property(arbitraryLanesRequest, (request) => {
          expect(
            searchParamsToLanesQuery(
              WIDE_DEF,
              lanesQueryToSearchParams(request),
            ),
          ).toStrictEqual(request);
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "a getOptions request reads back as it was written",
    () => {
      fc.assert(
        fc.property(arbitraryOptionsRequest, (request) => {
          expect(
            searchParamsToOptionsQuery(optionsQueryToSearchParams(request)),
          ).toStrictEqual(request);
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test("two lists on one field read back as two", () => {
    const request: RowsQuery = {
      ...BASE,
      filters: [
        { field: "status", op: "in", values: ["open", "done"] },
        { field: "status", op: "in", values: ["open"] },
      ],
      limit: 50,
    };
    expect(
      searchParamsToRowsQuery(WIDE_DEF, rowsQueryToSearchParams(request)),
    ).toStrictEqual(request);
  });

  test("a literal period's open upper bound reads back open", () => {
    const request: RowsQuery = {
      ...BASE,
      filters: [
        {
          field: "created_at",
          op: "between",
          min: "2026-11-01T00:00:00Z",
          max: "2026-12-01T00:00:00Z",
          maxOpen: true,
        },
      ],
      limit: 50,
    };
    expect(
      searchParamsToRowsQuery(WIDE_DEF, rowsQueryToSearchParams(request)),
    ).toStrictEqual(request);
  });

  test("a request that is not the shape of one, or that a source cannot read (an empty sort or an empty list among them), is refused", () => {
    for (const raw of [
      "",
      "not json",
      "[]",
      JSON.stringify({ ...BASE, sort: [], limit: 1 }),
      JSON.stringify({
        ...BASE,
        filters: [{ field: "region", op: "in", values: [] }],
        limit: 1,
      }),
      JSON.stringify({ ...BASE, limit: -1 }),
      JSON.stringify({ ...BASE, limit: 1.5 }),
      JSON.stringify({ ...BASE, combine: "xor", limit: 1 }),
      JSON.stringify({
        ...BASE,
        filters: [{ field: "status", op: "in", values: "paid" }],
        limit: 1,
      }),
      JSON.stringify({
        ...BASE,
        filters: [{ field: "nowhere", op: "blank" }],
        limit: 1,
      }),
      JSON.stringify({
        ...BASE,
        filters: [{ field: "created_at", op: "in_period", period: "today" }],
        limit: 1,
      }),
      JSON.stringify({ ...BASE, includeCount: "yes", limit: 1 }),
    ]) {
      expect(() =>
        searchParamsToRowsQuery(
          WIDE_DEF,
          new URLSearchParams({ query: raw }),
        ),
      ).toThrow(SourceError);
    }
  });

  test("an unknown operator is refused by name, with its field", () => {
    const raw = JSON.stringify({
      ...BASE,
      filters: [{ field: "status", op: "nope" }],
      limit: 1,
    });
    expect(() =>
      searchParamsToRowsQuery(WIDE_DEF, new URLSearchParams({ query: raw })),
    ).toThrow(
      expect.objectContaining({
        code: "invalid_op",
        params: { field: "status", op: "nope" },
      }),
    );
  });
});
