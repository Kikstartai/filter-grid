import { offerAll } from "./grid-def.fixture";
import { describe, expect, test } from "bun:test";

import {
  decodeQuery,
  defaultQuery,
  encodeQuery,
  type Filter,
  type ValueFilter,
  type QueryState,
} from "@kikstart/filter-grid";

import { listGridPage, type SqlExecutor } from "./query-runner";
import {
  buildCappedCountSql,
  buildPageSql,
  QueryRejected,
  type SqlQuery,
} from "./sql-builder";
import type { IndexDef, ServerGridDef } from "./server-def";

const FOLDER = "11111111-1111-4111-8111-111111111111";

const DECLARED: IndexDef[] = [
  { filter: [], sort: ["created_at"] },
  { filter: ["starred"], sort: ["created_at"] },
  { filter: ["folder_id"], sort: ["created_at"] },
  { text: "name" },
  { array: "tags" },
];

const DEF: ServerGridDef = offerAll({
  id: "files",
  table: "files",
  defaultSort: [{ field: "created_at", direction: "desc" }],
  totalFields: ["size"],
  fields: [
    { key: "id", label: "ID", type: "id" },
    { key: "name", label: "Name", type: "text" },
    { key: "note", label: "Note", type: "text", nullable: true },
    { key: "size", label: "Size", type: "integer" },
    { key: "rate", label: "Rate", type: "decimal", nullable: true },
    { key: "starred", label: "Starred", type: "boolean" },
    { key: "due", label: "Due", type: "date", nullable: true },
    { key: "created_at", label: "Created", type: "datetime" },
    { key: "deleted_at", label: "Deleted", type: "datetime", nullable: true },
    { key: "folder_id", label: "Folder", type: "id", nullable: true },
    { key: "tags", label: "Tags", type: "array", nullable: true },
    { key: "labels", label: "Labels", type: "array", nullable: true },
  ],
  indexes: [
    ...DECLARED,
    { filter: ["deleted_at", "rate", "due"], sort: ["size"] },
    { text: "note" },
    { array: "labels" },
  ],
});

const BASE = defaultQuery(DEF);
const OFF: ServerGridDef = offerAll({
  ...DEF,
  indexes: DECLARED,
});

function where(query: Partial<QueryState>): SqlQuery {
  const sql = buildCappedCountSql(DEF, { ...BASE, ...query });
  const start = sql.text.indexOf(" WHERE ") + " WHERE ".length;
  return {
    text: sql.text.slice(start, sql.text.indexOf(" LIMIT ")),
    values: sql.values,
  };
}

function text(field: string, op: ValueFilter["op"], value: string): Filter {
  return { field, op, value };
}

function recording(answer: (sql: SqlQuery) => object[]) {
  const calls: SqlQuery[] = [];
  const execute: SqlExecutor = async <T extends object>(sql: SqlQuery) => {
    calls.push(sql);
    return answer(sql) as T[];
  };
  return { calls, execute };
}

describe("the SQL of a range", () => {
  test("an open bound is a strict comparison", () => {
    expect(
      where({
        filters: [
          text("created_at", "greater_than", "2026-01-01T00:00:00Z"),
          text("created_at", "less_than", "2026-02-01T00:00:00Z"),
        ],
      }),
    ).toEqual({
      text: "t.created_at > $1::timestamptz AND t.created_at < $2::timestamptz",
      values: ["2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z"],
    });
  });

  test("an excluded range is the two sides outside it, and keeps an empty cell", () => {
    expect(
      where({
        filters: [{ field: "rate", op: "not_between", min: "1.5", max: "2.5" }],
      }),
    ).toEqual({
      text: "(t.rate < $1::numeric OR t.rate > $2::numeric OR t.rate IS NULL)",
      values: ["1.5", "2.5"],
    });
    expect(
      where({
        filters: [text("size", "less_or_equal", "5")],
      }).text,
    ).toBe("t.size <= $1::bigint");
    expect(
      where({
        filters: [text("due", "not_equals", "2026-03-01")],
      }),
    ).toEqual({
      text: "(t.due <> $1::date OR t.due IS NULL)",
      values: ["2026-03-01"],
    });
  });

  test("two ranges on one field are two clauses", () => {
    expect(
      where({
        filters: [
          text("size", "greater_or_equal", "5"),
          text("size", "not_equals", "9"),
        ],
      }).text,
    ).toBe("t.size >= $1::bigint AND t.size <> $2::bigint");
  });
});

describe("the SQL of a text filter", () => {
  test("each operator is one comparison with the value's wildcards escaped", () => {
    expect(where({ filters: [text("note", "starts_with", "50%")] })).toEqual({
      text: "t.note ILIKE $1",
      values: ["50\\%%"],
    });
    expect(
      where({ filters: [text("note", "ends_with", "_v2")] }).values,
    ).toEqual(["%\\_v2"]);
    expect(
      where({ filters: [text("note", "contains", " gift ")] }).values,
    ).toEqual(["%gift%"]);
  });

  test("a negation keeps an empty cell on a nullable field", () => {
    expect(where({ filters: [text("note", "not_contains", "gift")] })).toEqual({
      text: "(t.note NOT ILIKE $1 OR t.note IS NULL)",
      values: ["%gift%"],
    });
    expect(
      where({ filters: [text("name", "not_contains", "gift")] }).text,
    ).toBe("t.name NOT ILIKE $1");
    expect(where({ filters: [text("note", "not_equals", "50%")] })).toEqual({
      text: "t.note IS DISTINCT FROM $1",
      values: ["50%"],
    });
  });

  test("several on one field are ANDed, or ORed under match any", () => {
    const texts = [
      text("note", "contains", "gift"),
      text("note", "not_contains", "card"),
    ];
    expect(where({ filters: texts }).text).toBe(
      "t.note ILIKE $1 AND (t.note NOT ILIKE $2 OR t.note IS NULL)",
    );
    expect(where({ filters: texts, combine: "or" }).text).toBe(
      "(t.note ILIKE $1 OR (t.note NOT ILIKE $2 OR t.note IS NULL))",
    );
  });
});

describe("the SQL of the new field types", () => {
  test("an overlap is one array parameter", () => {
    expect(
      where({
        filters: [{ field: "tags", op: "any_of", values: ["red", "blue"] }],
      }),
    ).toEqual({
      text: "t.tags && $1::text[]",
      values: [["red", "blue"]],
    });
  });

  test("a boolean is cast, and a blank is IS NULL", () => {
    expect(
      where({
        filters: [{ field: "starred", op: "any_of", values: ["true"] }],
      }),
    ).toEqual({
      text: "t.starred = $1::boolean",
      values: ["true"],
    });
    expect(
      where({
        filters: [
          { field: "folder_id", op: "any_of", values: [FOLDER] },
          { field: "deleted_at", op: "blank" },
        ],
      }).text,
    ).toBe("t.folder_id = $1::uuid AND t.deleted_at IS NULL");
  });

  test("a date is read back as its day and a decimal as a number", () => {
    const { text: sql } = buildPageSql(DEF, BASE, 10);
    expect(sql).toContain("to_char(t.due, 'YYYY-MM-DD') AS due");
    expect(sql).toContain("t.rate::float8 AS rate");
    expect(sql).toContain("t.starred, ");
    expect(sql).toContain("t.tags, t.labels FROM files t");
  });

  test("a query core encodes and decodes into the same SQL", () => {
    const query: QueryState = {
      ...BASE,
      filters: [
        { field: "starred", op: "any_of", values: ["false"] },
        { field: "size", op: "not_between", min: "1", max: "9" },
        text("due", "greater_than", "2026-01-01"),
        text("note", "ends_with", ".pdf"),
        { field: "labels", op: "any_of", values: ["a"] },
      ],
    };
    const decoded = decodeQuery(DEF, encodeQuery(DEF, query));
    expect(buildCappedCountSql(DEF, decoded)).toEqual(
      buildCappedCountSql(DEF, query),
    );
  });
});

describe("on the declared indexes only", () => {
  test("an operator an index answers runs in index order with one statement", async () => {
    const def: ServerGridDef = offerAll({
      ...OFF,
      indexes: [
        ...(OFF.indexes ?? []),
        { filter: ["deleted_at"], sort: ["created_at"] },
      ],
    });
    for (const op of ["blank", "not_blank"] as const) {
      const { calls, execute } = recording(() => []);
      await listGridPage(
        def,
        execute,
        { ...BASE, filters: [{ field: "deleted_at", op }] },
        20,
      );
      expect(calls).toHaveLength(1);
      expect(calls[0].text).toContain(
        `WHERE t.deleted_at ${op === "blank" ? "IS NULL" : "IS NOT NULL"} ORDER BY t.created_at DESC, t.id DESC LIMIT 21`,
      );
    }
    const texted = recording(() => []);
    await listGridPage(
      OFF,
      texted.execute,
      { ...BASE, filters: [text("name", "contains", "ac")] },
      20,
    );
    expect(texted.calls[0].text).toContain("t.name ILIKE $1");
  });

  test("any operator on a field an index names runs live, negations included", async () => {
    const filters: Filter[] = [
      text("name", "not_contains", "gift"),
      { field: "tags", op: "none_of", values: ["a"] },
      {
        field: "created_at",
        op: "not_between",
        min: "2026-01-01",
        max: "2026-02-01",
      },
    ];
    for (const filter of filters) {
      const { calls, execute } = recording(() => []);
      await listGridPage(OFF, execute, { ...BASE, filters: [filter] }, 20);
      expect(calls).toHaveLength(1);
    }
  });

  test("a field no index names takes no filter, refused with filter_not_indexed before any SQL", async () => {
    const filters: Filter[] = [
      { field: "deleted_at", op: "blank" },
      text("note", "contains", "gift"),
      { field: "size", op: "greater_than", value: "1" },
    ];
    for (const filter of filters) {
      const { calls, execute } = recording(() => []);
      const error = await listGridPage(
        OFF,
        execute,
        { ...BASE, filters: [filter] },
        20,
      ).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(QueryRejected);
      expect(error).toMatchObject({
        error: "not_indexed",
        code: "filter_not_indexed",
        params: { field: filter.field },
      });
      expect(calls).toHaveLength(0);
    }
  });
});
