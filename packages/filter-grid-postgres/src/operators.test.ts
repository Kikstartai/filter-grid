import { describe, expect, test } from "bun:test";

import {
  decodeQuery,
  defaultQuery,
  encodeQuery,
  type Filter,
  type IndexDef,
  type ValueFilter,
  type QueryState,
} from "@kikstart/filter-grid";

import { validateGridDef } from "./index-defs.ts";
import { listGridPage, type SqlExecutor } from "./query-runner.ts";
import {
  buildCappedCountSql,
  buildPageSql,
  QueryRejected,
  type SqlQuery,
} from "./sql-builder.ts";
import type { PostgresGridDef } from "./storage.ts";

const FOLDER = "11111111-1111-4111-8111-111111111111";

const DECLARED: IndexDef[] = [
  { filter: [], sort: ["created_at"] },
  { filter: ["starred"], sort: ["created_at"] },
  { filter: ["folder_id"], sort: ["created_at"] },
  { text: "name" },
  { array: "tags" },
];

const DEF: PostgresGridDef = {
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
  enforceIndexes: false,
  indexes: [
    ...DECLARED,
    { filter: ["deleted_at", "rate", "due"], sort: ["size"] },
    { text: "note" },
    { array: "labels" },
  ],
};

const BASE = defaultQuery(DEF);
const OFF: PostgresGridDef = {
  ...DEF,
  enforceIndexes: true,
  indexes: DECLARED,
};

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

describe("with every operation not allowed", () => {
  test("an operator an index answers runs in index order with one statement", async () => {
    const def: PostgresGridDef = {
      ...OFF,
      indexes: [
        ...(OFF.indexes ?? []),
        { filter: ["deleted_at"], sort: ["created_at"] },
      ],
    };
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

  test("an operator on a declared field that no index of its types answers is refused before any SQL, naming the field and the operator", async () => {
    const refusals: [Filter, string][] = [
      [text("name", "not_contains", "gift"), "name"],
      [{ field: "tags", op: "none_of", values: ["a"] }, "tags"],
      [
        {
          field: "created_at",
          op: "not_between",
          min: "2026-01-01",
          max: "2026-02-01",
        },
        "created_at",
      ],
    ];
    for (const [filter, field] of refusals) {
      const { calls, execute } = recording(() => []);
      const error = await listGridPage(
        OFF,
        execute,
        { ...BASE, filters: [filter] },
        20,
      ).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(QueryRejected);
      expect(error).toMatchObject({
        error: "unindexed_query",
        code: "filter_unindexed",
        params: { field, op: filter.op },
      });
      expect(calls).toHaveLength(0);
    }
  });

  test("a field no index declares takes no filter at all, whichever way the grid enforces", async () => {
    for (const filter of [
      { field: "deleted_at", op: "blank" } satisfies Filter,
      text("note", "contains", "gift"),
      { field: "size", op: "greater_than", value: "1" } satisfies Filter,
    ]) {
      for (const def of [OFF, { ...OFF, enforceIndexes: false }]) {
        const error = await listGridPage(
          def,
          recording(() => []).execute,
          { ...BASE, filters: [filter] },
          20,
        ).catch((caught: unknown) => caught);
        expect(error).toMatchObject({ code: "unindexed_query" });
      }
    }
  });
});

describe("the def rules of the new indexes", () => {
  test("the test def is valid", () => {
    expect(validateGridDef(DEF)).toEqual([]);
  });

  test("with every operation not allowed, a filtered index is not the index of the unfiltered grid", () => {
    expect(
      validateGridDef({
        ...OFF,
        indexes: [
          { filter: ["deleted_at"], sort: ["created_at"] },
          ...(DEF.indexes ?? []).slice(1),
        ],
      }),
    ).toEqual([
      "defaultSort: no index with no filter sorts on exactly created_at",
    ]);
  });

  test("an array is neither a filter nor a sort column, and its index needs an array", () => {
    expect(
      validateGridDef({
        ...DEF,
        indexes: [
          ...(DEF.indexes ?? []),
          { filter: ["tags"], sort: ["created_at"] },
          { filter: [], sort: ["tags"] },
          { array: "name" },
          { array: "tags" },
          { array: "nope" },
        ],
      }),
    ).toEqual([
      'index tags|created_at: tags is an array; its index is { array: "tags" }',
      "index |tags: a nullable field cannot be a keyset sort",
      "index |tags: tags is an array, which has no order",
      "index array:name: name is not an array field",
      "index array:tags is declared twice",
      "index array:nope: unknown array field nope",
    ]);
  });

  test("a text index needs a text field without options", () => {
    expect(
      validateGridDef({
        ...DEF,
        indexes: [
          ...(DEF.indexes ?? []),
          { text: "size" },
          { text: "starred" },
          { text: "nope" },
        ],
      }),
    ).toEqual([
      "index text:size: size is not a text field without options",
      "index text:starred: starred is not a text field without options",
      "index text:nope: unknown text field nope",
    ]);
  });
});
