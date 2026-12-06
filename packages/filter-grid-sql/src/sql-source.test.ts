import { describe, expect, setSystemTime, test } from "bun:test";

import {
  createGridSource,
  CSV_BOM,
  decodeQuery,
  SourceError,
  toZoneStart,
  type FacetCount,
  type LanePage,
  type QueryState,
} from "@kikstart/filter-grid";

import { TEST_DEF } from "./sql-def.fixture.ts";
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
    const { rows } = createSqlSource(TEST_DEF, execute);
    const page = await rows({ ...query(TEST_DEF), limit: 25 }, signal);
    expect(page).toEqual({ rows: [], nextCursor: null });
    expect(sent[0].text).toEndWith("LIMIT 26");
  });

  test("a limit past the most a page holds is capped", async () => {
    const { execute, sent } = recordingExecutor([]);
    const { rows } = createSqlSource(TEST_DEF, execute);
    await rows({ ...query(TEST_DEF), limit: 100_000 }, signal);
    expect(sent[0].text).toEndWith("LIMIT 1001");
  });

  test("count is capped, and exact on request", async () => {
    const { execute, sent } = recordingExecutor([{ count: 10_001 }]);
    const { count } = createSqlSource(TEST_DEF, execute);
    expect(await count?.({ ...query(TEST_DEF), exact: false }, signal)).toEqual(
      { count: 10_000, capped: true },
    );
    expect(sent[0].text).toContain("LIMIT 10001");
    expect(await count?.({ ...query(TEST_DEF), exact: true }, signal)).toEqual({
      count: 10_001,
      capped: false,
    });
    expect(sent[1].text).not.toContain("LIMIT");
  });

  test("totals answer one sum per total field", async () => {
    const { execute } = recordingExecutor([
      { count: 7, total_sum: 1, number_sum: 2 },
    ]);
    const { totals } = createSqlSource(TEST_DEF, execute);
    expect(await totals?.(query(TEST_DEF, "f.status.in=open"), signal)).toEqual(
      [
        { field: "total", available: true, sum: 1, rows: 7 },
        { field: "number", available: true, sum: 2, rows: 7 },
      ],
    );
  });

  test("lane counts are one statement, each lane bounded at the cap under the other filters, every lane answered", async () => {
    const { execute, sent } = recordingExecutor([
      { lane: "open", count: 10_001 },
    ]);
    const { laneCounts } = createSqlSource(TEST_DEF, execute);
    expect(
      await laneCounts?.(
        {
          ...query(TEST_DEF, "f.status.in=done&f.region.in=north"),
          lanes: ["open", "done"],
        },
        signal,
      ),
    ).toEqual([
      { lane: "open", count: 10_000, capped: true },
      { lane: "done", count: 0, capped: false },
    ]);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toBe(
      'SELECT l.lane::text AS lane, (SELECT count(*)::int FROM (SELECT 1 FROM "things" t WHERE t.region = $1::text AND t.status = ANY($2::text[]) AND t.status = l.lane LIMIT 10001) capped) AS count FROM unnest($3::text[]) AS l(lane)',
    );
    expect(sent[0].values).toEqual([
      "north",
      ["open", "done"],
      ["open", "done"],
    ]);
  });

  test("lane rows are one statement, each lane its own ordered page one row past the limit, every lane answered in order", async () => {
    const { execute, sent } = recordingExecutor([
      { "lane#": "open", "at#": 1, id: "a" },
      { "lane#": "open", "at#": 2, id: "b" },
    ]);
    const { laneRows } = createSqlSource(TEST_DEF, execute);
    const pages = (await laneRows?.(
      {
        ...query(TEST_DEF, "f.status.in=done&f.region.in=north"),
        lanes: ["open", "done"],
        limit: 1,
      },
      signal,
    )) as LanePage[];
    expect(pages.map(({ lane, rows }) => [lane, rows])).toEqual([
      ["open", [{ id: "a" }]],
      ["done", []],
    ]);
    expect(pages.map((page) => page.nextCursor !== null)).toEqual([
      true,
      false,
    ]);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain(
      "FROM unnest($3::text[]) WITH ORDINALITY AS l(lane, at) CROSS JOIN LATERAL (SELECT ",
    );
    expect(sent[0].text).toContain(
      'FROM \"things\" t WHERE t.region = $1::text AND t.status = ANY($2::text[]) AND t.status = l.lane ORDER BY t.created_at DESC, t.id DESC LIMIT 2) p ORDER BY l.at, p."at#"',
    );
  });

  test("facets count only the named fields, each under the other filters", async () => {
    const { execute, sent } = recordingExecutor([
      { value: "open", count: 3, total_sum: 0, number_sum: 0 },
    ]);
    const { facets } = createSqlSource(TEST_DEF, execute);
    const counts = (await facets?.(
      { ...query(TEST_DEF, "f.status.in=open"), fields: ["region", "status"] },
      signal,
    )) as FacetCount[];
    expect(counts.map((item) => item.field)).toEqual(["status", "region"]);
    expect(sent[0].text).not.toContain("t.status = ");
    expect(sent[1].text).toContain("t.status = ");
    await facets?.({ ...query(TEST_DEF, ""), fields: ["region"] }, signal);
    expect(sent).toHaveLength(3);
    expect(sent[2].text).toContain("t.region");
    expect(
      facets?.({ ...query(TEST_DEF, ""), fields: ["name"] }, signal),
    ).rejects.toMatchObject({ code: "unknown_field" });
  });

  test("a feature the def cannot answer is absent, and edits only with the edit option", () => {
    const { execute } = recordingExecutor([]);
    const bare = createSqlSource({ ...TEST_DEF, totalFields: [] }, execute);
    expect(bare.totals).toBeUndefined();
    expect(bare.export).toBeFunction();
    expect(bare.options).toBeFunction();
    expect(bare.saveEdits).toBeUndefined();
    expect(bare.changeLane).toBeUndefined();
    const editing = createSqlSource(TEST_DEF, execute, {
      edit: { fields: ["note"] },
    });
    expect(editing.saveEdits).toBeFunction();
  });

  test("export answers the CSV of every matching row, the columns asked for", async () => {
    const { execute } = recordingExecutor([
      { count: 1, id: "a", name: "Ann", total: 120 },
    ]);
    const exported = createSqlSource(TEST_DEF, execute).export;
    const csv = await exported?.(
      { ...query(TEST_DEF), columns: ["name"] },
      signal,
    );
    expect(csv).toBe(`${CSV_BOM}"Name"\r\n"Ann"\r\n`);
    await expect(
      exported?.({ ...query(TEST_DEF), columns: ["nope"] }, signal),
    ).rejects.toMatchObject({ code: "unknown_field" });
  });
});

describe("refusals", () => {
  test("Postgres's cancel is a query_timeout, unless the request was dropped", async () => {
    const canceled = Object.assign(new Error("canceled"), { code: "57014" });
    const execute: SqlExecutor = async () => {
      throw canceled;
    };
    const { rows } = createSqlSource(TEST_DEF, execute);
    const error = await rows({ ...query(TEST_DEF), limit: 10 }, signal).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(SourceError);
    expect(error).toMatchObject({
      code: "query_timeout",
      params: {},
    });
    const dropped = new AbortController();
    dropped.abort();
    await expect(
      rows({ ...query(TEST_DEF), limit: 10 }, dropped.signal),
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

describe("through createGridSource", () => {
  test("the source sends the remaining values and the grid zone's day", async () => {
    const { execute, sent } = recordingExecutor([]);
    setSystemTime(new Date("2026-11-15T12:00:00Z"));
    try {
      const source = createGridSource(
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
    const { rows } = createSqlSource(TEST_DEF, execute);
    await rows(
      {
        ...query(
          TEST_DEF,
          "q=smith&f.status.in=open&f.name.neq=Ann&sort=total.asc",
        ),
        limit: 10,
      },
      signal,
    );
    expect(sent[0].text).toContain(
      "WHERE t.status = $1::text AND t.name <> $2::text AND t.name ILIKE $3 ORDER BY t.total ASC, t.id ASC",
    );
    expect(sent[0].values).toEqual(["open", "Ann", "%smith%"]);
  });
});

describe("options", () => {
  test("a field's options are its distinct values, labelled, matched past the minimum length, in label order, to the limit", async () => {
    const { execute, sent } = recordingExecutor([
      { value: "Acme", label: "Acme" },
    ]);
    const { options } = createSqlSource(TEST_DEF, execute);
    expect(await options?.("name", { query: "ac" }, signal)).toEqual([
      { value: "Acme", label: "Acme" },
    ]);
    expect(sent[0]).toEqual({
      text: "SELECT * FROM (SELECT t.value::text AS value, min(t.label COLLATE pg_c_utf8) AS label FROM (SELECT o.name AS value, o.name::text AS label FROM \"things\" o) t WHERE t.value IS NOT NULL AND t.value <> '' AND t.label IS NOT NULL AND t.label <> '' AND t.label ILIKE $1 GROUP BY t.value) options ORDER BY options.label COLLATE pg_c_utf8, options.value COLLATE pg_c_utf8 LIMIT 20",
      values: ["%ac%"],
    });
    await options?.("name", { query: "a" }, signal);
    expect(sent[1].text).not.toContain("ILIKE");
  });

  test("a lookup reads another relation, a list of values asks for those options in one read, and declared options never reach the database", async () => {
    const { execute, sent } = recordingExecutor([]);
    const { options } = createSqlSource(TEST_DEF, execute, {
      lookups: { name: { relation: "people", value: "name", label: "title" } },
    });
    await options?.("name", { values: ["Ann", "Bo", "Ann"] }, signal);
    expect(sent[0].text).toContain(
      "FROM (SELECT o.name AS value, o.title::text AS label FROM \"people\" o) t WHERE t.value IS NOT NULL AND t.value <> '' AND t.label IS NOT NULL AND t.label <> '' AND t.value = ANY($1::text[]) GROUP BY t.value",
    );
    expect(sent[0].text).toEndWith("LIMIT 2");
    expect(sent[0].values).toEqual([["Ann", "Bo"]]);
    const declared = await options?.("status", { query: "op" }, signal);
    expect(
      (declared as { value: string }[]).map((option) => option.value),
    ).toEqual(["open"]);
    expect(sent).toHaveLength(1);
  });
});
