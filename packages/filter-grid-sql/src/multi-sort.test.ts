import { describe, expect, test } from "bun:test";

import {
  decodeCursor,
  defaultQuery,
  encodeCursor,
  type GridRow,
  type QueryState,
  type SortDirection,
} from "@kikstart/filter-grid";

import { TEST_DEF, offerAll, recordingExecutor } from "./sql-def.fixture.ts";
import { listGridPage } from "./sql-source.ts";
import { buildPageSql } from "./sql.ts";
import type { SqlGridDef } from "./sql-def.ts";

const DEF: SqlGridDef = TEST_DEF;
const BASE = defaultQuery(DEF);
const ID = "018f4b5e-0000-7000-8000-000000000001";

function sorted(
  sorts: [string, SortDirection][],
  query: QueryState = BASE,
): QueryState {
  return {
    ...query,
    sort: sorts.map(([field, direction]) => ({ field, direction })),
  };
}

describe("a composite order an index declares", () => {
  const query = sorted([
    ["number", "desc"],
    ["total", "desc"],
  ]);

  test("orders by every column and then the key, all one way", () => {
    const sql = buildPageSql(DEF, query, 50);
    expect(sql.text).toEndWith(
      'FROM "things" t ORDER BY t.number DESC, t.total DESC, t.id DESC LIMIT 51',
    );
  });

  test("pages by one row comparison over the whole sort key", () => {
    const cursor = encodeCursor(["7", "1200", ID]);
    const sql = buildPageSql(DEF, { ...query, cursor }, 50);
    expect(sql.text).toContain(
      "WHERE (t.number, t.total, t.id) < ($1::bigint, $2::bigint, $3::uuid) ORDER BY",
    );
    expect(sql.values).toEqual(["7", "1200", ID]);
  });

  test("the next cursor holds every sort value of the last row", async () => {
    const rows: GridRow[] = [
      { id: ID, number: 7, total: 1200 },
      { id: ID.replace(/1$/, "2"), number: 7, total: 900 },
      { id: ID.replace(/1$/, "3"), number: 6, total: 100 },
    ];
    const { execute } = recordingExecutor(rows);
    const page = await listGridPage(DEF, execute, query, 2);
    expect(page.nextCursor).not.toBeNull();
    expect(decodeCursor(page.nextCursor ?? "")).toEqual([
      "7",
      "900",
      String(rows[1].id),
    ]);
  });

  test("a cursor of the wrong length or with a bad value is refused", () => {
    const short = encodeCursor(["7", ID]);
    const bad = encodeCursor(["7", "abc", ID]);
    for (const cursor of [short, bad]) {
      expect(() => buildPageSql(DEF, { ...query, cursor }, 50)).toThrow();
    }
  });

  test("a cursor takes a number as the server printed it", () => {
    const def: SqlGridDef = offerAll({
      ...DEF,
      fields: [...DEF.fields, { key: "rate", label: "Rate", type: "decimal" }],
    });
    const byRate = sorted([
      ["created_at", "desc"],
      ["rate", "desc"],
      ["name", "desc"],
    ]);
    const cursor = encodeCursor([
      "2026-01-01T00:00:00.000000Z",
      "1e-7",
      "",
      ID,
    ]);
    const sql = buildPageSql(def, { ...byRate, cursor }, 20);
    expect(sql.values).toEqual(["2026-01-01T00:00:00.000000Z", "1e-7", "", ID]);
    const bad = encodeCursor([
      "2026-01-01T00:00:00.000000Z",
      "1e-7; DROP",
      "",
      ID,
    ]);
    expect(() => buildPageSql(def, { ...byRate, cursor: bad }, 20)).toThrow();
    const nul = encodeCursor([
      "2026-01-01T00:00:00.000000Z",
      "1",
      "a\u0000b",
      ID,
    ]);
    expect(() => buildPageSql(def, { ...byRate, cursor: nul }, 20)).toThrow();
  });

  test("runs with no size probe: it is no narrowed query", async () => {
    const { execute, sent } = recordingExecutor([]);
    await listGridPage(DEF, execute, query, 50);
    expect(sent).toHaveLength(1);
  });
});

describe("a further sort column from another index", () => {
  const query = sorted([
    ["created_at", "desc"],
    ["total", "asc"],
    ["name", "asc"],
  ]);

  test("orders each column its own way, with the key after the first", () => {
    expect(buildPageSql(DEF, query, 20).text).toEndWith(
      "ORDER BY t.created_at DESC, t.total ASC, t.name COLLATE pg_c_utf8 ASC, t.id DESC LIMIT 21",
    );
  });

  test("mixed directions page by a spelled-out keyset", () => {
    const cursor = encodeCursor([
      "2026-01-01T00:00:00.000000Z",
      "500",
      "it's",
      ID,
    ]);
    const sql = buildPageSql(DEF, { ...query, cursor }, 20);
    expect(sql.text).toContain(
      "WHERE t.created_at <= $1::timestamptz AND (t.created_at < $1::timestamptz OR (t.created_at = $1::timestamptz AND (t.total > $2::bigint OR (t.total = $2::bigint AND (t.name COLLATE pg_c_utf8 > $3::text OR (t.name = $3::text AND t.id < $4::uuid))))))",
    );
    expect(sql.values).toEqual([
      "2026-01-01T00:00:00.000000Z",
      "500",
      "it's",
      ID,
    ]);
  });
});
