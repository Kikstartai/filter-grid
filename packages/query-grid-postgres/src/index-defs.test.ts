import { describe, expect, test } from "bun:test";

import {
  normalizeStoredGridDef,
  type IndexDef,
  type IndexedGridDef,
} from "@kikstart/query-grid";

import { TEST_DEF } from "./grid-def.fixture.ts";
import { describeIndex, validateGridDef } from "./index-defs.ts";
import type { PostgresGridDef } from "./storage.ts";

describe("validateGridDef", () => {
  test("the test def is valid", () => {
    expect(validateGridDef(TEST_DEF)).toEqual([]);
  });

  test("bad indexes are named", () => {
    const broken: PostgresGridDef = {
      ...TEST_DEF,
      totalFields: ["name", "total", "total"],
      fields: TEST_DEF.fields.map((field) =>
        field.key === "total" ? { ...field, currency: "rand" } : field,
      ),
      searchFields: ["created_at", "missing"],
      indexes: [
        { filter: [], sort: ["note"] },
        { filter: ["missing"], sort: ["total"] },
        { filter: ["status"], sort: ["status"] },
        { filter: ["region"], sort: [] },
        { filter: [], sort: ["created_at"] },
        { filter: [], sort: ["created_at"] },
        { not: "an index" } as unknown as IndexDef,
      ],
    };
    const problems = validateGridDef(broken).join("\n");
    expect(problems).toContain("a nullable field cannot be a keyset sort");
    expect(problems).toContain("unknown filter field missing");
    expect(problems).toContain("status is both a filter and a sort column");
    expect(problems).toContain("an index needs at least one sort column");
    expect(problems).toContain(
      "an index is { filter, sort }, { text } or { array }; the search columns are `search` on the def",
    );
    expect(problems).toContain("is declared twice");
    expect(problems).toContain("created_at is a datetime");
    expect(problems).toContain("unknown field missing");
    expect(problems).toContain("total: name is not a non-null money");
    expect(problems).toContain("total: total is declared twice");
    expect(problems).toContain("total: rand is not a currency code");
  });

  test("the default sort must be an index", () => {
    expect(
      validateGridDef({
        ...TEST_DEF,
        indexes: [{ filter: [], sort: ["total"] }],
      }),
    ).toContain(
      "defaultSort: no index with no filter sorts on exactly created_at",
    );
  });

  test("a default order of several columns needs an unfiltered index on exactly those columns", () => {
    const byStatus = {
      ...TEST_DEF,
      defaultSort: [
        { field: "status", direction: "asc" as const },
        { field: "created_at", direction: "asc" as const },
      ],
    };
    expect(
      validateGridDef({
        ...byStatus,
        indexes: [
          ...TEST_DEF.indexes,
          { filter: [], sort: ["status", "created_at"] },
        ],
      }),
    ).toEqual([]);
    expect(validateGridDef(byStatus)).toEqual([
      "defaultSort: no index with no filter sorts on exactly status, created_at",
    ]);
    expect(
      validateGridDef({
        ...byStatus,
        indexes: [
          ...TEST_DEF.indexes,
          { filter: [], sort: ["status", "created_at", "total"] },
        ],
      }),
    ).toEqual([
      "defaultSort: no index with no filter sorts on exactly status, created_at",
    ]);
  });

  test("a default order runs one way, names known fields once and has at most three", () => {
    const sort = (field: string, direction: "asc" | "desc" = "desc") => ({
      field,
      direction,
    });
    const withOrder = (defaultSort: ReturnType<typeof sort>[]) =>
      validateGridDef({
        ...TEST_DEF,
        defaultSort,
        indexes: [
          ...TEST_DEF.indexes,
          { filter: [], sort: defaultSort.map((item) => item.field) },
        ],
      });
    expect(withOrder([sort("created_at"), sort("total", "asc")])).toEqual([
      "defaultSort: total runs against the first column, and one index read gives every column one direction",
    ]);
    expect(withOrder([])).toContain(
      "defaultSort: the default order names no field",
    );
    expect(withOrder([sort("created_at"), sort("created_at")])).toContain(
      "defaultSort: created_at is declared twice",
    );
    expect(withOrder([sort("created_at"), sort("gone")])).toContain(
      "defaultSort: unknown field gone",
    );
    expect(
      withOrder([
        sort("created_at"),
        sort("total"),
        sort("status"),
        sort("region"),
      ]),
    ).toContain("defaultSort: an order has at most 3 columns");
  });

  test("an aggregate is by non-null fields with fixed options, small enough to keep", () => {
    expect(
      validateGridDef({ ...TEST_DEF, aggregateBy: ["status", "region"] }),
    ).toEqual([]);
    expect(
      validateGridDef({ ...TEST_DEF, aggregateBy: ["status", "note"] }),
    ).toEqual(["aggregateBy: note is not a non-null field with fixed options"]);
    expect(
      validateGridDef({
        ...TEST_DEF,
        fields: TEST_DEF.fields.map((field) =>
          field.key === "region" ? { ...field, nullable: true } : field,
        ),
        aggregateBy: ["status", "region"],
      }),
    ).toEqual([
      "aggregateBy: region is not a non-null field with fixed options",
    ]);
    const many = Array.from({ length: 101 }, (_, at) => ({
      value: String(at),
      label: String(at),
    }));
    const wide: PostgresGridDef = {
      ...TEST_DEF,
      fields: TEST_DEF.fields.map((field) =>
        field.key === "status" || field.key === "region"
          ? { ...field, options: many }
          : field,
      ),
      aggregateBy: ["status", "region"],
    };
    expect(validateGridDef(wide)).toEqual([
      "aggregateBy: status, region make 10201 aggregate rows, over 10000",
    ]);
    expect(validateGridDef({ ...TEST_DEF, aggregateTable: undefined })).toEqual(
      ["aggregateBy needs an aggregateTable"],
    );
    expect(validateGridDef({ ...TEST_DEF, aggregateBy: undefined })).toEqual([
      "aggregateTable needs at least one aggregateBy field",
    ]);
    expect(
      validateGridDef({
        ...TEST_DEF,
        aggregateBy: ["region"],
        laneField: "status",
      }),
    ).toEqual(["laneField: status is not one of aggregateBy"]);
  });
});

describe("describeIndex", () => {
  test("names the filters, the sort and the further sort columns", () => {
    expect(
      describeIndex({ filter: ["status_code"], sort: ["created_at"] }),
    ).toBe("status_code =, sort created_at");
    expect(describeIndex({ filter: [], sort: ["item_count", "total"] })).toBe(
      "no filter, sort item_count, then total",
    );
  });
});

describe("a stored def and validateGridDef agree on the index rules", () => {
  const { table, aggregateTable, ...storable } = TEST_DEF;
  const STORED: IndexedGridDef = {
    ...storable,
    fields: [...TEST_DEF.fields, { key: "tags", label: "Tags", type: "array" }],
  };

  function toPostgres(def: IndexedGridDef): PostgresGridDef {
    return {
      ...def,
      table,
      aggregateTable: def.aggregateBy && aggregateTable,
    };
  }

  function withIndex(index: IndexDef): IndexedGridDef {
    return { ...STORED, indexes: [...STORED.indexes, index] };
  }

  test("a def accepted as stored is valid for the server too", () => {
    const valid: IndexedGridDef[] = [
      STORED,
      withIndex({ filter: ["region"], sort: ["total", "number"] }),
      withIndex({ filter: ["status", "note"], sort: ["number"] }),
      withIndex({ text: "name" }),
      withIndex({ array: "tags" }),
    ];
    for (const def of valid) {
      const result = normalizeStoredGridDef(JSON.parse(JSON.stringify(def)));
      expect(result.ok).toBe(true);
      expect(result.ok && validateGridDef(toPostgres(result.def))).toEqual([]);
    }
  });

  test("each index rule a stored def is refused for, the server refuses too", () => {
    const refused: [string, IndexedGridDef][] = [
      ["index_nullable_sort", withIndex({ filter: [], sort: ["note"] })],
      [
        "index_sort_is_filter",
        withIndex({ filter: ["status"], sort: ["status"] }),
      ],
      ["index_array_sort", withIndex({ filter: [], sort: ["tags"] })],
      [
        "index_array_filter",
        withIndex({ filter: ["tags"], sort: ["created_at"] }),
      ],
      [
        "index_sort_repeats",
        withIndex({ filter: ["region"], sort: ["total", "id"] }),
      ],
      [
        "index_duplicate",
        withIndex({ filter: ["status"], sort: ["created_at"] }),
      ],
      ["index_not_text", withIndex({ text: "status" })],
      ["index_not_array", withIndex({ array: "name" })],
    ];
    for (const [code, def] of refused) {
      const result = normalizeStoredGridDef(JSON.parse(JSON.stringify(def)));
      expect(
        result.ok ? [] : result.problems.map((problem) => problem.code),
      ).toEqual([code]);
      expect(validateGridDef(toPostgres(def))).toHaveLength(1);
    }
  });
});
