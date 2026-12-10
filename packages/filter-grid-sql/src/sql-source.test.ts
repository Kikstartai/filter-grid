import { describe, expect, test } from "bun:test";

import {
  decodeQuery,
  type LanePage,
  type QueryState,
} from "@kikstart/filter-grid";

import { recordingExecutor, TEST_DEF } from "./sql-def.fixture.ts";
import type { SqlGridDef } from "./sql-def.ts";
import { createSqlSource } from "./sql-source.ts";

const signal = new AbortController().signal;

function query(def: SqlGridDef, search = ""): QueryState {
  return decodeQuery(def, new URLSearchParams(search));
}

describe("the functions", () => {
  test("a limit past the most a page holds is capped", async () => {
    const { execute, sent } = recordingExecutor([]);
    const { rows } = createSqlSource(TEST_DEF, execute);
    await rows({ ...query(TEST_DEF), limit: 100_000 }, signal);
    expect(sent[0].text).toEndWith("LIMIT 1001");
  });

  test("lane counts are one statement, each lane under the other filters, every lane answered", async () => {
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
      { lane: "open", count: 10_001 },
      { lane: "done", count: 0 },
    ]);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toBe(
      'SELECT t.status::text AS lane, count(*)::float8 AS count FROM "things" t WHERE t.region = $1::text AND t.status = ANY($2::text[]) GROUP BY t.status',
    );
    expect(sent[0].values).toEqual(["north", ["open", "done"]]);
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

  test("a feature the def cannot answer is absent, and edits only with the edit option", () => {
    const { execute } = recordingExecutor([]);
    const bare = createSqlSource({ ...TEST_DEF, totalFields: [] }, execute);
    expect(bare.totals).toBeUndefined();
    expect(bare.export).toBeUndefined();
    expect(bare.options).toBeFunction();
    expect(bare.saveEdits).toBeUndefined();
    expect(bare.changeLane).toBeUndefined();
    const editing = createSqlSource(TEST_DEF, execute, {
      edit: { fields: ["note"] },
    });
    expect(editing.saveEdits).toBeFunction();
  });
});

describe("refusals", () => {
  test("intent only the browser understands is refused: the server sees plain values only", async () => {
    const { execute, sent } = recordingExecutor([]);
    const { rows } = createSqlSource(TEST_DEF, execute);
    const plain = {
      ...query(TEST_DEF),
      filters: [
        { field: "created_at", op: "in_period" as const, period: "today" },
      ],
      limit: 10,
    };
    await expect(rows(plain, signal)).rejects.toMatchObject({
      code: "literal_required",
      params: { field: "created_at", op: "in_period" },
    });
    expect(sent).toEqual([]);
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

describe("a calculated field", () => {
  const def: SqlGridDef = {
    ...TEST_DEF,
    fields: [
      ...TEST_DEF.fields,
      {
        key: "line_value",
        label: "Line value",
        type: "money",
        expression: "[total] * [number]",
      },
    ],
  };

  test("is never selected, with or without Match any", async () => {
    const { execute, sent } = recordingExecutor([]);
    const { rows } = createSqlSource(def, execute);
    await rows({ ...query(def), limit: 10 }, signal);
    await rows(
      {
        ...query(def, "match=any&f.status.in=open&f.region.in=north"),
        limit: 10,
      },
      signal,
    );
    expect(sent).toHaveLength(2);
    expect(sent[0].text).toContain("total");
    expect(sent[1].text).toContain("OFFSET 0");
    expect(sent.every((sql) => !sql.text.includes("line_value"))).toBe(true);
  });
});
