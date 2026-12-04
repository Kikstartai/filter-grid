import { describe, expect, setSystemTime, test } from "bun:test";

import {
  createServerSource,
  CSV_BOM,
  decodeQuery,
  SourceError,
  toZoneStart,
  type FacetCount,
  type QueryState,
} from "@kikstart/filter-grid";

import { OPEN_DEF, TEST_DEF } from "./sql-def.fixture.ts";
import type { SqlGridDef } from "./sql-def.ts";
import { createSqlSource, type SqlExecutor } from "./sql-source.ts";
import type { SqlQuery } from "./sql.ts";

const signal = new AbortController().signal;

interface Recorded {
  execute: SqlExecutor;
  sent: SqlQuery[];
}

function recordingExecutor(rows: object[]): Recorded {
  const sent: SqlQuery[] = [];
  const execute: SqlExecutor = async <T extends object>(sql: SqlQuery) => {
    sent.push(sql);
    return rows as T[];
  };
  return { execute, sent };
}

function query(def: SqlGridDef, search = ""): QueryState {
  return decodeQuery(def, new URLSearchParams(search));
}

describe("the functions", () => {
  test("rows answer a keyset page with the requested limit", async () => {
    const { execute, sent } = recordingExecutor([]);
    const { rows } = createSqlSource(OPEN_DEF, execute);
    const page = await rows({ ...query(OPEN_DEF), limit: 25 }, signal);
    expect(page).toEqual({ rows: [], nextCursor: null });
    expect(sent[0].text).toEndWith("LIMIT 26");
  });

  test("a limit past the most a page holds is capped", async () => {
    const { execute, sent } = recordingExecutor([]);
    const { rows } = createSqlSource(OPEN_DEF, execute);
    await rows({ ...query(OPEN_DEF), limit: 100_000 }, signal);
    expect(sent[0].text).toEndWith("LIMIT 1001");
  });

  test("count is capped, and exact on request", async () => {
    const { execute, sent } = recordingExecutor([{ count: 10_001 }]);
    const { count } = createSqlSource(OPEN_DEF, execute);
    expect(await count?.({ ...query(OPEN_DEF), exact: false }, signal)).toEqual(
      { count: 10_000, capped: true },
    );
    expect(sent[0].text).toContain("LIMIT 10001");
    expect(await count?.({ ...query(OPEN_DEF), exact: true }, signal)).toEqual({
      count: 10_001,
      capped: false,
    });
    expect(sent[1].text).not.toContain("LIMIT");
  });

  test("totals answer one sum per total field", async () => {
    const { execute } = recordingExecutor([
      { count: 7, total_sum: 1, number_sum: 2 },
    ]);
    const { totals } = createSqlSource(OPEN_DEF, execute);
    expect(await totals?.(query(OPEN_DEF, "f.status.in=open"), signal)).toEqual(
      [
        { field: "total", available: true, sum: 1, rows: 7 },
        { field: "number", available: true, sum: 2, rows: 7 },
      ],
    );
  });

  test("facets count each field with options under the other filters", async () => {
    const { execute, sent } = recordingExecutor([
      { value: "open", count: 3, total_sum: 0, number_sum: 0 },
    ]);
    const { facets } = createSqlSource(OPEN_DEF, execute);
    const counts = (await facets?.(
      query(OPEN_DEF, "f.status.in=open"),
      signal,
    )) as FacetCount[];
    expect(counts.map((item) => item.field)).toEqual(["status", "region"]);
    expect(sent[0].text).not.toContain("t.status = ");
    expect(sent[1].text).toContain("t.status = ");
  });

  test("a feature the def cannot answer is absent, and edits only with the edit option", () => {
    const { execute } = recordingExecutor([]);
    const bare = createSqlSource(
      { ...OPEN_DEF, totalFields: [], exportLimit: 0 },
      execute,
    );
    expect(bare.totals).toBeUndefined();
    expect(bare.export).toBeUndefined();
    expect(bare.saveEdits).toBeUndefined();
    expect(bare.changeLane).toBeUndefined();
    const editing = createSqlSource(OPEN_DEF, execute, {
      edit: { fields: ["note"] },
    });
    expect(editing.saveEdits).toBeFunction();
  });

  test("export answers the CSV of every matching row, the columns asked for", async () => {
    const { execute } = recordingExecutor([
      { count: 1, id: "a", name: "Ann", total: 120 },
    ]);
    const exported = createSqlSource(OPEN_DEF, execute).export;
    const csv = await exported?.(
      { ...query(OPEN_DEF), columns: ["name"] },
      signal,
    );
    expect(csv).toBe(`${CSV_BOM}"Name"\r\n"Ann"\r\n`);
    await expect(
      exported?.({ ...query(OPEN_DEF), columns: ["nope"] }, signal),
    ).rejects.toMatchObject({ code: "unknown_field" });
  });
});

describe("refusals", () => {
  test("a filter on a field no index names is refused with filter_not_indexed and no SQL", async () => {
    const { execute, sent } = recordingExecutor([]);
    const { rows } = createSqlSource(TEST_DEF, execute);
    await expect(
      rows({ ...query(TEST_DEF, "f.note.contains=gift"), limit: 10 }, signal),
    ).rejects.toMatchObject({
      code: "filter_not_indexed",
      params: { field: "note" },
    });
    expect(sent).toEqual([]);
  });

  test("a sort on a field in no index's sort is refused with sort_not_indexed and no SQL", async () => {
    const { execute, sent } = recordingExecutor([]);
    const { count } = createSqlSource(TEST_DEF, execute);
    await expect(
      count?.({ ...query(TEST_DEF, "sort=number.asc"), exact: true }, signal),
    ).rejects.toMatchObject({
      code: "sort_not_indexed",
      params: { field: "number" },
    });
    expect(sent).toEqual([]);
  });

  test("Postgres's cancel is a query_timeout with the grid's timeout, unless the request was dropped", async () => {
    const canceled = Object.assign(new Error("canceled"), { code: "57014" });
    const execute: SqlExecutor = async () => {
      throw canceled;
    };
    const { rows } = createSqlSource(
      { ...OPEN_DEF, statementTimeoutMs: 1234 },
      execute,
    );
    const error = await rows({ ...query(OPEN_DEF), limit: 10 }, signal).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(SourceError);
    expect(error).toMatchObject({
      code: "query_timeout",
      params: { ms: 1234 },
    });
    const dropped = new AbortController();
    dropped.abort();
    await expect(
      rows({ ...query(OPEN_DEF), limit: 10 }, dropped.signal),
    ).rejects.toBe(canceled);
  });

  test("intent only the browser understands is refused: the server sees plain values only", async () => {
    const { execute, sent } = recordingExecutor([]);
    const { rows } = createSqlSource(TEST_DEF, execute);
    const plain = {
      ...query(TEST_DEF),
      filters: [{ field: "status", op: "none_of" as const, values: ["open"] }],
      limit: 10,
    };
    await expect(rows(plain, signal)).rejects.toMatchObject({
      code: "literal_required",
      params: { field: "status", op: "none_of" },
    });
    expect(sent).toEqual([]);
  });
});

describe("through createServerSource", () => {
  test("the source sends the remaining values and the grid zone's day", async () => {
    const { execute, sent } = recordingExecutor([]);
    setSystemTime(new Date("2026-11-15T12:00:00Z"));
    try {
      const source = createServerSource(
        TEST_DEF,
        createSqlSource(TEST_DEF, execute),
        { timeZone: "Africa/Johannesburg" },
      );
      const base = query(TEST_DEF);
      await source.fetchPage(
        {
          ...base,
          filters: [{ field: "status", op: "none_of", values: ["open"] }],
        },
        10,
        signal,
      );
      expect(sent[0].values).toEqual(["done"]);
      await source.fetchPage(
        {
          ...base,
          filters: [{ field: "created_at", op: "eq", value: "2026-11-15" }],
        },
        10,
        signal,
      );
      expect(sent[1].text).toContain(
        "t.created_at >= $1::timestamptz AND t.created_at < $2::timestamptz",
      );
      expect(sent[1].values).toEqual([
        toZoneStart("2026-11-15", "Africa/Johannesburg"),
        toZoneStart("2026-11-16", "Africa/Johannesburg"),
      ]);
    } finally {
      setSystemTime();
    }
  });

  test("the search ANDs with any filter, in the grid's order", async () => {
    const { execute, sent } = recordingExecutor([]);
    const { rows } = createSqlSource(OPEN_DEF, execute);
    await rows(
      {
        ...query(
          OPEN_DEF,
          "q=smith&f.status.in=open&f.name.neq=Ann&sort=total.asc",
        ),
        limit: 10,
      },
      signal,
    );
    expect(sent[0].text).toContain(
      "WHERE t.status = $1::text AND t.name IS DISTINCT FROM $2 AND (t.name || ' ' || t.number::text) ILIKE $3 ORDER BY t.total ASC, t.id ASC",
    );
    expect(sent[0].values).toEqual(["open", "Ann", "%smith%"]);
  });
});
