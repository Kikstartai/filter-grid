import { describe, expect, test } from "bun:test";

import {
  defaultQuery,
  SourceError,
  type Filter,
  type QueryState,
} from "@kikstart/filter-grid";
import { encodeCursor } from "@/lib/grid-query";

import { TEST_DEF, offerAll, recordingExecutor } from "./sql-def.fixture";
import { sqlRows } from "./sql-reads";
import {
  buildCountSql,
  buildGroupSql,
  buildPageSql,
  type SqlQuery,
} from "./sql";
import type { SqlGridDef } from "./sql-def";

const BASE: QueryState = {
  filters: [],
  group: [],
  combine: "and",
  search: null,
  sort: TEST_DEF.defaultSort,
  cursor: null,
};
const ID = "018f4b5e-0000-7000-8000-000000000001";

describe("buildPageSql", () => {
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
  test("a grid without totals answers none and reads nothing", async () => {
    const { execute, sent } = recordingExecutor([]);
    const bare = { ...TEST_DEF, totalFields: undefined };
    const answer = await sqlRows(execute, TEST_DEF.relation, bare, {
      ...BASE,
      limit: 0,
      want: { totals: true },
    });
    expect(answer.totals).toEqual([]);
    expect(sent).toEqual([]);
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
    const sql = buildCountSql(
      {
        ...def,
      },
      { ...BASE, filters },
    );
    const match = /WHERE (.*)$/.exec(sql.text);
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

  test("none of on an array that is never null keeps a row with an empty array", () => {
    expect(where({ field: "labels", op: "none_of", values: ["gift"] })).toEqual(
      { text: "NOT (t.labels && $1::text[])", values: [["gift"]] },
    );
  });

  test("an operator the field does not take is refused with its code", () => {
    expect(
      refusal({ field: "status", op: "contains", value: "op" }),
    ).toMatchObject({
      code: "invalid_op",
      params: { field: "status", op: "contains" },
    });
  });

  test("a period must be literal by the time it reaches the server", () => {
    expect(
      refusal({ field: "created_at", op: "in_period", period: "last-7-days" }),
    ).toMatchObject({
      code: "literal_required",
      params: { field: "created_at", op: "in_period" },
    });
    expect(
      refusal({ field: "status", op: "none_of", values: ["open"] }),
    ).toMatchObject({
      code: "invalid_op",
      params: { field: "status", op: "none_of" },
    });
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
