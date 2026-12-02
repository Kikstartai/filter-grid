import { describe, expect, test } from "bun:test";

import type { IndexDef } from "@kikstart/filter-grid";

import { TEST_DEF } from "./grid-def.fixture.ts";
import { validateGridDef } from "./index-defs.ts";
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
      "an index is { filter, sort }, { text } or { array }; the search columns are `searchFields` on the def",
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
          ...(TEST_DEF.indexes ?? []),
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
          ...(TEST_DEF.indexes ?? []),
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
          ...(TEST_DEF.indexes ?? []),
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

  test("a lane field has options, and every limit is a positive integer under its maximum", () => {
    expect(validateGridDef({ ...TEST_DEF, laneField: "name" })).toEqual([
      "laneField: name is not a field with options",
    ]);
    expect(validateGridDef({ ...TEST_DEF, countCap: 0 })).toEqual([
      "limit countCap must be a positive integer",
    ]);
    expect(validateGridDef({ ...TEST_DEF, pageLimit: 5000 })).toEqual([
      "limit pageLimit is at most 1000",
    ]);
    expect(
      validateGridDef({ ...TEST_DEF, exportLimit: 0, editLimit: 20 }),
    ).toEqual([]);
  });

  test("with indexes not enforced the default order needs only columns an index declares", () => {
    expect(
      validateGridDef({
        ...TEST_DEF,
        enforceIndexes: false,
        defaultSort: [{ field: "region", direction: "asc" }],
      }),
    ).toEqual([]);
    expect(
      validateGridDef({
        ...TEST_DEF,
        enforceIndexes: false,
        defaultSort: [{ field: "name", direction: "asc" }],
      }),
    ).toEqual(["defaultSort: no index with no filter sorts on exactly name"]);
    expect(
      validateGridDef({
        ...TEST_DEF,
        indexes: [],
        defaultSort: [{ field: "name", direction: "asc" }],
      }),
    ).toEqual(["defaultSort: no index with no filter sorts on exactly name"]);
  });
});
