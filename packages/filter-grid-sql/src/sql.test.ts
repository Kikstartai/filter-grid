import { describe, expect, test } from "bun:test";

import {
  decodeCursor,
  defaultQuery,
  encodeCursor,
  SourceError,
  type Filter,
  type GridRow,
  type QueryState,
  type SortState,
} from "@kikstart/filter-grid";

import { TEST_DEF, offerAll } from "./sql-def.fixture.ts";
import {
  getGridCount,
  listFacetCounts,
  listGridGroups,
  listGridTotals,
  type SqlExecutor,
} from "./sql-source.ts";
import {
  buildCappedCountSql,
  buildExactCountSql,
  buildFacetSql,
  buildGroupSql,
  buildPageSql,
  buildTotalSql,
  toPageResult,
  type SqlQuery,
} from "./sql.ts";
import type { SqlGridDef } from "./sql-def.ts";

const BASE: QueryState = {
  filters: [],
  group: [],
  combine: "and",
  search: null,
  sort: TEST_DEF.defaultSort,
  cursor: null,
};
const ID = "018f4b5e-0000-7000-8000-000000000001";

const BY_TOTAL: SortState[] = [{ field: "total", direction: "asc" }];

describe("buildPageSql", () => {
  test("a filter and a sort on any field the def offers become SQL in every statement, with no index list to pass", () => {
    const query: QueryState = {
      ...BASE,
      filters: [{ field: "note", op: "contains", value: "gift" }],
      sort: [{ field: "name", direction: "asc" }],
    };
    for (const statement of [
      buildPageSql(TEST_DEF, query, 10),
      buildCappedCountSql(TEST_DEF, query),
      buildExactCountSql(TEST_DEF, query),
      buildTotalSql(TEST_DEF, query),
    ]) {
      expect(statement.text).toContain("t.note ILIKE $1");
    }
    expect(buildPageSql(TEST_DEF, query, 10).text).toContain(
      "ORDER BY t.name COLLATE pg_c_utf8 ASC, t.id ASC",
    );
  });

  test("the first page orders by the sort then the key and probes one extra row", () => {
    const sql = buildPageSql(TEST_DEF, BASE, 50);
    expect(sql.text).toEndWith(
      'FROM "things" t ORDER BY t.created_at DESC, t.id DESC LIMIT 51',
    );
    expect(sql.text).not.toContain("OFFSET");
    expect(sql.text).toContain("t.total::float8 AS total");
    expect(sql.values).toEqual([]);
  });

  test("a cursor becomes a row comparison after the filters", () => {
    const query: QueryState = {
      ...BASE,
      filters: [{ field: "status", op: "in", values: ["open"] }],
      sort: BY_TOTAL,
      cursor: encodeCursor(["1200", ID]),
    };
    const sql = buildPageSql(TEST_DEF, query, 10);
    expect(sql.text).toContain(
      "WHERE t.status = $1::text AND (t.total, t.id) > ($2::bigint, $3::uuid) ORDER BY t.total ASC, t.id ASC LIMIT 11",
    );
    expect(sql.values).toEqual(["open", "1200", ID]);
  });

  test("a descending cursor compares with less-than", () => {
    const query: QueryState = {
      ...BASE,
      cursor: encodeCursor(["2026-01-01T00:00:00.000000Z", ID]),
    };
    expect(buildPageSql(TEST_DEF, query, 10).text).toContain(
      "(t.created_at, t.id) < ($1::timestamptz, $2::uuid)",
    );
  });

  test("several values of one field are one array parameter under ANY", () => {
    const query: QueryState = {
      ...BASE,
      filters: [
        { field: "status", op: "in", values: ["open", "done"] },
        { field: "region", op: "in", values: ["north"] },
      ],
    };
    const page = buildPageSql(
      {
        ...TEST_DEF,
      },
      query,
      10,
    );
    expect(page.text).toContain(
      "WHERE t.status = ANY($1::text[]) AND t.region = $2::text ORDER BY",
    );
    expect(page.values).toEqual([["open", "done"], "north"]);
    const count = buildCappedCountSql(TEST_DEF, {
      ...BASE,
      filters: [{ field: "status", op: "in", values: ["open", "done"] }],
    });
    expect(count.text).toContain(
      "WHERE t.status = ANY($1::text[]) LIMIT 10001",
    );
    expect(count.values).toEqual([["open", "done"]]);
  });

  test("a value list past the field's cap is refused with a code", () => {
    const capped = {
      ...TEST_DEF,
      fields: TEST_DEF.fields.map((field) =>
        field.key === "status" ? { ...field, maxValues: 1 } : field,
      ),
    };
    const query: QueryState = {
      ...BASE,
      filters: [{ field: "status", op: "in", values: ["open", "done"] }],
    };
    let refusal: unknown = null;
    try {
      buildPageSql(capped, query, 10);
    } catch (error) {
      refusal = error;
    }
    expect(refusal).toBeInstanceOf(SourceError);
    expect(refusal).toMatchObject({
      code: "too_many_values",
      params: { field: "status", max: 1 },
    });
  });

  test("a range bounds the sort column", () => {
    const query: QueryState = {
      ...BASE,
      filters: [
        {
          field: "created_at",
          op: "between",
          min: "2026-01-01T00:00:00Z",
          max: "2026-02-01T00:00:00Z",
        },
      ],
    };
    expect(buildPageSql(TEST_DEF, query, 10).text).toContain(
      "WHERE t.created_at >= $1::timestamptz AND t.created_at <= $2::timestamptz ORDER BY",
    );
  });

  test("the search is one group per word, each an OR over the fields a word can match, in the grid's order and paged by its keyset", () => {
    const words: QueryState = { ...BASE, search: " acme  42 ", sort: BY_TOTAL };
    const both = buildPageSql(TEST_DEF, words, 10);
    expect(both.text).toEndWith(
      'FROM "things" t WHERE t.name ILIKE $1 AND (t.name ILIKE $2 OR t.number = $3::bigint) ORDER BY t.total ASC, t.id ASC LIMIT 11',
    );
    expect(both.values).toEqual(["%acme%", "%42%", "42"]);
    const query: QueryState = { ...BASE, search: " 50%_off ", sort: BY_TOTAL };
    const sql = buildPageSql(TEST_DEF, query, 10);
    expect(sql.text).toEndWith(
      'FROM "things" t WHERE t.name ILIKE $1 ORDER BY t.total ASC, t.id ASC LIMIT 11',
    );
    expect(sql.values).toEqual(["%50\\%\\_off%"]);
    expect(buildPageSql(TEST_DEF, query, 10)).toEqual(sql);
  });

  test("the page size is capped per request", () => {
    expect(buildPageSql(TEST_DEF, BASE, 1_000_000).text).toEndWith(
      "LIMIT 1001",
    );
    expect(buildPageSql(TEST_DEF, BASE, Number.NaN).text).toEndWith(
      "LIMIT 201",
    );
  });

  test("a reorder field the def does not list still pages from a cursor", () => {
    const def: SqlGridDef = offerAll({ ...TEST_DEF, reorderField: "rank" });
    const sql = buildPageSql(
      def,
      {
        ...BASE,
        sort: [{ field: "rank", direction: "asc" }],
        cursor: encodeCursor(["1.5", ID]),
      },
      10,
    );
    expect(sql.text).toContain(
      "WHERE (t.rank, t.id) > ($1::numeric, $2::uuid)",
    );
    expect(sql.values).toEqual(["1.5", ID]);
  });

  test("an unknown field or a bad value is rejected before any SQL exists", () => {
    expect(() =>
      buildPageSql(
        TEST_DEF,
        { ...BASE, sort: [{ field: "id; drop", direction: "asc" }] },
        10,
      ),
    ).toThrow(SourceError);
    expect(() =>
      buildPageSql(
        TEST_DEF,
        {
          ...BASE,
          filters: [{ field: "status", op: "in", values: ["x' OR 1=1"] }],
        },
        10,
      ),
    ).toThrow(SourceError);
    expect(() =>
      buildPageSql(TEST_DEF, { ...BASE, cursor: "garbage" }, 10),
    ).toThrow(SourceError);
    for (const forged of [
      encodeCursor(["not a date", ID]),
      encodeCursor(["2026-01-01T00:00:00Z", "not-a-uuid"]),
    ]) {
      let refusal: unknown = null;
      try {
        buildPageSql(TEST_DEF, { ...BASE, cursor: forged }, 10);
      } catch (error) {
        refusal = error;
      }
      expect(refusal).toMatchObject({ code: "invalid_cursor" });
    }
  });
});

describe("counts and totals", () => {
  test("the capped count never scans past the cap", () => {
    expect(buildCappedCountSql(TEST_DEF, BASE).text).toBe(
      'SELECT count(*)::int AS count FROM (SELECT 1 FROM "things" t LIMIT 10001) capped',
    );
  });

  test("the totals sum every total field over every matching row", () => {
    const query: QueryState = {
      ...BASE,
      filters: [{ field: "region", op: "in", values: ["north"] }],
    };
    expect(buildTotalSql(TEST_DEF, query)).toEqual({
      text: 'SELECT count(*)::float8 AS count, coalesce(sum(t.total), 0)::float8 AS total_sum, coalesce(sum(t.number), 0)::float8 AS number_sum FROM "things" t WHERE t.region = $1::text',
      values: ["north"],
    });
    expect(() =>
      buildTotalSql({ ...TEST_DEF, totalFields: undefined }, query),
    ).toThrow("no totals");
  });

  test("a facet counts its field under the other filters, never its own", () => {
    const query: QueryState = {
      ...BASE,
      filters: [
        { field: "status", op: "in", values: ["open"] },
        { field: "region", op: "in", values: ["north"] },
      ],
    };
    expect(buildFacetSql(TEST_DEF, query, "status")).toEqual({
      text: "SELECT NULLIF(t.status, '')::text AS value, count(*)::float8 AS count, coalesce(sum(t.total), 0)::float8 AS total_sum, coalesce(sum(t.number), 0)::float8 AS number_sum FROM \"things\" t WHERE t.region = $1::text GROUP BY NULLIF(t.status, '') ORDER BY count(*) DESC, NULLIF(t.status, '') COLLATE pg_c_utf8 ASC NULLS LAST",
      values: ["north"],
    });
  });

  test("a list field's facet joins each row once per distinct value it holds, and once with none when it holds none", () => {
    const def = {
      ...TEST_DEF,
      totalFields: undefined,
      fields: [
        ...TEST_DEF.fields,
        {
          key: "tags",
          label: "Tags",
          type: "array" as const,
          options: [{ value: "a", label: "A" }],
        },
      ],
    };
    expect(buildFacetSql(def, BASE, "tags")).toEqual({
      text: 'SELECT e.value::text AS value, count(*)::float8 AS count FROM "things" t LEFT JOIN LATERAL (SELECT DISTINCT v::text AS value FROM unnest(t.tags) AS v WHERE v IS NOT NULL) e ON true GROUP BY e.value ORDER BY count(*) DESC, e.value COLLATE pg_c_utf8 ASC NULLS LAST',
      values: [],
    });
  });

  function recordingExecutor(rows: object[]): {
    execute: SqlExecutor;
    sent: SqlQuery[];
  } {
    const sent: SqlQuery[] = [];
    const execute: SqlExecutor = async <T extends object>(sql: SqlQuery) => {
      sent.push(sql);
      return rows as T[];
    };
    return { execute, sent };
  }

  test("with every operation allowed the count, exact count, totals and facets are live and exact", async () => {
    const counted = recordingExecutor([{ count: 12_345 }]);
    expect(await getGridCount(TEST_DEF, counted.execute, BASE, false)).toEqual({
      count: 10_000,
      capped: true,
    });
    expect(await getGridCount(TEST_DEF, counted.execute, BASE, true)).toEqual({
      count: 12_345,
      capped: false,
    });
    expect(counted.sent[1].text).toBe(
      'SELECT count(*)::float8 AS count FROM "things" t',
    );
    const summed = recordingExecutor([
      { count: 40, total_sum: 10000, number_sum: 40400 },
    ]);
    expect(await listGridTotals(TEST_DEF, summed.execute, BASE)).toEqual([
      { field: "total", available: true, sum: 10000, rows: 40 },
      {
        field: "number",
        available: true,
        sum: 40400,
        rows: 40,
      },
    ]);
    const faceted = recordingExecutor([
      { value: "open", count: 3, total_sum: 30, number_sum: 3 },
    ]);
    const facets = await listFacetCounts(TEST_DEF, faceted.execute, BASE, [
      "status",
      "region",
    ]);
    expect(faceted.sent).toHaveLength(2);
    expect(facets).toEqual([
      {
        field: "status",
        value: "open",
        count: 3,
        sums: { total: 30, number: 3 },
      },
      {
        field: "region",
        value: "open",
        count: 3,
        sums: { total: 30, number: 3 },
      },
    ]);
  });

  test("on a def with no index beyond its filters and sorts, the count, exact count, totals, facets and groups all run live", async () => {
    const { execute, sent } = recordingExecutor([
      { count: 7, value: "open", total_sum: 1, number_sum: 2 },
    ]);
    expect(await getGridCount(TEST_DEF, execute, BASE, false)).toEqual({
      count: 7,
      capped: false,
    });
    expect(await getGridCount(TEST_DEF, execute, BASE, true)).toEqual({
      count: 7,
      capped: false,
    });
    expect(await listGridTotals(TEST_DEF, execute, BASE)).toEqual([
      { field: "total", available: true, sum: 1, rows: 7 },
      { field: "number", available: true, sum: 2, rows: 7 },
    ]);
    expect(
      await listFacetCounts(TEST_DEF, execute, BASE, ["status", "region"]),
    ).toHaveLength(2);
    expect(
      (await listGridGroups(TEST_DEF, execute, { ...BASE, group: ["status"] }))
        .groups,
    ).toHaveLength(1);
    expect(sent).toHaveLength(6);
  });

  test("a grid without totals answers none and reads nothing", async () => {
    const { execute, sent } = recordingExecutor([]);
    const bare = { ...TEST_DEF, totalFields: undefined };
    expect(await listGridTotals(bare, execute, BASE)).toEqual([]);
    expect(sent).toEqual([]);
  });
});

describe("toPageResult", () => {
  const row = (n: number): GridRow => ({
    id: `${ID.slice(0, -1)}${n}`,
    created_at: `2026-01-0${n}T00:00:00.000000Z`,
  });

  test("the extra row becomes the next cursor, from the last kept row in its wire form", () => {
    const page = toPageResult(TEST_DEF, BASE, [row(3), row(2), row(1)], 2);
    expect(page.rows).toHaveLength(2);
    expect(page.nextCursor).not.toBeNull();
    expect(decodeCursor(page.nextCursor!)).toEqual([
      "2026-01-02T00:00:00Z",
      String(row(2).id),
    ]);
  });

  test("a short page ends the feed", () => {
    const page = toPageResult(TEST_DEF, BASE, [row(1)], 2);
    expect(page).toEqual({ rows: [row(1)], nextCursor: null });
  });
});

describe("blank values", () => {
  const def: SqlGridDef = offerAll({
    ...TEST_DEF,
    fields: TEST_DEF.fields.map((field) =>
      field.key === "region" ? { ...field, nullable: true } : field,
    ),
  });
  const withFilter = (filter: Filter): QueryState => ({
    ...BASE,
    filters: [filter],
  });

  test("blank on a text is IS NULL or the empty text, and takes no parameter", () => {
    const sql = buildPageSql(
      def,
      withFilter({ field: "note", op: "blank" }),
      50,
    );
    expect(sql.text).toContain(
      "WHERE (t.note IS NULL OR t.note = '') ORDER BY",
    );
    expect(sql.values).toEqual([]);
  });

  test("not blank on a text is IS NOT NULL and not the empty text", () => {
    const sql = buildCappedCountSql(
      def,
      withFilter({ field: "note", op: "not_blank" }),
    );
    expect(sql.text).toContain(
      "WHERE t.note IS NOT NULL AND t.note <> '' LIMIT",
    );
    expect(sql.values).toEqual([]);
  });

  test("blank beside real values is one OR group, so the other filters still AND", () => {
    const one = buildPageSql(
      def,
      withFilter({ field: "region", op: "in", values: [null, "north"] }),
      50,
    );
    expect(one.text).toContain(
      "WHERE (t.region = $1::text OR t.region IS NULL OR t.region = '')",
    );
    expect(one.values).toEqual(["north"]);
    const two = buildPageSql(
      def,
      withFilter({
        field: "region",
        op: "in",
        values: ["north", null, "south"],
      }),
      50,
    );
    expect(two.text).toContain(
      "WHERE (t.region = ANY($1::text[]) OR t.region IS NULL OR t.region = '')",
    );
    expect(two.values).toEqual([["north", "south"]]);
  });

  test("blank on a field that is never blank is refused", () => {
    expect(() =>
      buildPageSql(def, withFilter({ field: "status", op: "blank" }), 50),
    ).toThrow(SourceError);
    expect(() =>
      buildPageSql(
        def,
        withFilter({ field: "status", op: "in", values: [null] }),
        50,
      ),
    ).toThrow(SourceError);
  });
});

describe("the SQL of each operator", () => {
  const OWNER = "018f4b5e-0000-7000-8000-0000000000aa";
  const def: SqlGridDef = offerAll({
    ...TEST_DEF,
    fields: [
      ...TEST_DEF.fields,
      {
        key: "owner",
        label: "Owner",
        type: "id",
        nullable: true,
        lookup: { labelField: "name" },
      },
      { key: "tags", label: "Tags", type: "array", nullable: true },
      { key: "labels", label: "Labels", type: "array" },
      { key: "due", label: "Due", type: "date" },
      {
        key: "category",
        label: "Category",
        type: "enum",
        options: [
          { value: "a", label: "A" },
          { value: "b", label: "B" },
        ],
      },
    ],
  });

  function where(...filters: Filter[]): SqlQuery {
    const sql = buildCappedCountSql(
      {
        ...def,
      },
      { ...BASE, filters },
    );
    const match = /WHERE (.*) LIMIT \d+\) capped$/.exec(sql.text);
    return { text: match ? match[1] : sql.text, values: sql.values };
  }

  function refusal(...filters: Filter[]): unknown {
    try {
      buildPageSql(def, { ...BASE, filters }, 10);
    } catch (error) {
      return error;
    }
    return null;
  }

  test("blank and not blank take no parameter, and a text is blank when empty and an array when it has no items", () => {
    expect(where({ field: "note", op: "blank" })).toEqual({
      text: "(t.note IS NULL OR t.note = '')",
      values: [],
    });
    expect(where({ field: "note", op: "not_blank" })).toEqual({
      text: "t.note IS NOT NULL AND t.note <> ''",
      values: [],
    });
    expect(where({ field: "tags", op: "blank" })).toEqual({
      text: "(t.tags IS NULL OR cardinality(t.tags) = 0)",
      values: [],
    });
  });

  test("none of on a lookup is one <> ALL that keeps a blank cell unless blank is excluded too", () => {
    expect(where({ field: "owner", op: "none_of", values: [OWNER] })).toEqual({
      text: "(t.owner <> ALL($1::uuid[]) OR t.owner IS NULL)",
      values: [[OWNER]],
    });
    expect(
      where({ field: "owner", op: "none_of", values: [OWNER, null] }),
    ).toEqual({ text: "t.owner <> ALL($1::uuid[])", values: [[OWNER]] });
  });

  test("text equals is one plain comparison of the trimmed value", () => {
    expect(where({ field: "name", op: "eq", value: " Ann " })).toEqual({
      text: "t.name = $1::text",
      values: ["Ann"],
    });
  });

  test("all of on an array is containment, none of is the negated overlap", () => {
    expect(
      where({ field: "tags", op: "all_of", values: ["gift", "rush"] }),
    ).toEqual({ text: "t.tags @> $1::text[]", values: [["gift", "rush"]] });
    expect(where({ field: "tags", op: "none_of", values: ["gift"] })).toEqual({
      text: "(NOT (t.tags && $1::text[]) OR t.tags IS NULL)",
      values: [["gift"]],
    });
  });

  test("none of on an array that is never null keeps a row with an empty array", () => {
    expect(where({ field: "labels", op: "none_of", values: ["gift"] })).toEqual(
      { text: "NOT (t.labels && $1::text[])", values: [["gift"]] },
    );
  });

  test("number and date equals are one = comparison", () => {
    expect(where({ field: "total", op: "eq", value: "500" })).toEqual({
      text: "t.total = $1::bigint",
      values: ["500"],
    });
    expect(where({ field: "due", op: "eq", value: "2026-03-03" })).toEqual({
      text: "t.due = $1::date",
      values: ["2026-03-03"],
    });
  });

  test("an operator the field does not take is refused with its code", () => {
    expect(
      refusal({ field: "status", op: "contains", value: "op" }),
    ).toMatchObject({
      code: "invalid_op",
      params: { field: "status", op: "contains" },
    });
  });

  test("a period and an exclusion over fixed values must be literal by the time they reach the server", () => {
    expect(
      refusal({ field: "created_at", op: "in_period", preset: "last-7-days" }),
    ).toMatchObject({
      code: "literal_required",
      params: { field: "created_at", op: "in_period" },
    });
    expect(
      refusal({ field: "status", op: "none_of", values: ["open"] }),
    ).toMatchObject({
      code: "literal_required",
      params: { field: "status", op: "none_of" },
    });
  });

  test("more filters than the user's cap read, since a scope adds its filters to the user's", () => {
    const filters: Filter[] = Array.from({ length: 21 }, (_, at) => ({
      field: "total",
      op: "gte",
      value: String(at),
    }));
    expect(refusal(...filters)).toBeNull();
  });
});

describe("a nullable sort column", () => {
  test("sorts its blanks last ascending and first descending, and pages past them by a spelled-out keyset", () => {
    const asc = buildPageSql(
      TEST_DEF,
      {
        ...defaultQuery(TEST_DEF),
        sort: [{ field: "note", direction: "asc" }],
      },
      10,
    );
    expect(asc.text).toEndWith(
      "ORDER BY t.note COLLATE pg_c_utf8 ASC NULLS LAST, t.id ASC LIMIT 11",
    );
    const desc = buildPageSql(
      TEST_DEF,
      {
        ...defaultQuery(TEST_DEF),
        sort: [{ field: "note", direction: "desc" }],
      },
      10,
    );
    expect(desc.text).toEndWith(
      "ORDER BY t.note COLLATE pg_c_utf8 DESC NULLS FIRST, t.id DESC LIMIT 11",
    );
    const pastBlank = buildPageSql(
      TEST_DEF,
      {
        ...defaultQuery(TEST_DEF),
        sort: [{ field: "note", direction: "asc" }],
        cursor: encodeCursor([null, ID]),
      },
      10,
    );
    expect(pastBlank.text).toContain(
      "WHERE t.note IS NULL AND t.id > $1::uuid",
    );
  });
});

describe("a query the def cannot express", () => {
  test("a search with no search fields, or a group on a field that is no group field, is refused before any SQL", () => {
    const noSearch = { ...TEST_DEF, searchFields: [] };
    expect(() =>
      buildPageSql(noSearch, { ...defaultQuery(noSearch), search: "acme" }, 10),
    ).toThrow("invalid_query");
    expect(() =>
      buildGroupSql(TEST_DEF, { ...defaultQuery(TEST_DEF), group: ["total"] }),
    ).toThrow("invalid_query");
  });
});
