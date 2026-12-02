import { describe, expect, test } from "bun:test";

import {
  BLANK_GROUP,
  defaultQuery,
  GROUP_LIMIT,
  type QueryState,
} from "@kikstart/query-grid";

import { OPEN_DEF, TEST_DEF } from "./grid-def.fixture.ts";
import { createGridHandler } from "./grid-handler.ts";
import { listGridGroups, type SqlExecutor } from "./query-runner.ts";
import { buildGroupSql, QueryRejected, type SqlQuery } from "./sql-builder.ts";
import type { PostgresGridDef } from "./storage.ts";

const BASE = defaultQuery(OPEN_DEF);

function answering(answer: (sql: SqlQuery) => object[]) {
  const calls: SqlQuery[] = [];
  const execute: SqlExecutor = async <T extends object>(sql: SqlQuery) => {
    calls.push(sql);
    return answer(sql) as T[];
  };
  return { calls, execute };
}

describe("buildGroupSql", () => {
  test("it groups the filtered rows by the field, with the count and every total, largest first", () => {
    const sql = buildGroupSql(OPEN_DEF, {
      ...BASE,
      group: ["region"],
      filters: [{ field: "status", op: "any_of", values: ["open"] }],
    });
    expect(sql.text).toBe(
      "SELECT t.region::text AS value, count(*)::float8 AS count, coalesce(sum(t.total), 0)::float8 AS total_sum, coalesce(sum(t.number), 0)::float8 AS number_sum FROM things t WHERE t.status = $1::text GROUP BY t.region ORDER BY count(*) DESC, t.region LIMIT 201",
    );
    expect(sql.values).toEqual(["open"]);
  });

  test("two levels are one statement grouped by both fields", () => {
    const sql = buildGroupSql(OPEN_DEF, {
      ...BASE,
      group: ["status", "region"],
    });
    expect(sql.text).toContain("t.region::text AS subvalue");
    expect(sql.text).toContain("GROUP BY t.status, t.region");
    expect(sql.text).toContain(`LIMIT ${GROUP_LIMIT * GROUP_LIMIT + 1}`);
  });

  test("a lookup field also reads its label", () => {
    const def: PostgresGridDef = {
      ...OPEN_DEF,
      fields: OPEN_DEF.fields.map((field) =>
        field.key === "region"
          ? { ...field, options: undefined, lookup: { labelField: "name" } }
          : field,
      ),
    };
    expect(buildGroupSql(def, { ...BASE, group: ["region"] }).text).toContain(
      "min(t.name)::text AS label",
    );
  });

  test("with every operation not allowed a group is refused before any SQL, with its code", () => {
    expect(() =>
      buildGroupSql(TEST_DEF, { ...defaultQuery(TEST_DEF), group: ["status"] }),
    ).toThrow(QueryRejected);
    try {
      buildGroupSql(TEST_DEF, { ...defaultQuery(TEST_DEF), group: ["status"] });
    } catch (error) {
      expect(error).toMatchObject({
        error: "unindexed_query",
        code: "group_unindexed",
        params: { field: "status" },
      });
    }
    expect(() => buildGroupSql(OPEN_DEF, BASE)).toThrow(QueryRejected);
  });
});

describe("live group headers", () => {
  test("one level reads every header exactly, beside the search and Match any", async () => {
    const { calls, execute } = answering(() => [
      { value: "north", count: 30, total_sum: 900, number_sum: 60 },
      { value: "south", count: 12, total_sum: 400, number_sum: 20 },
    ]);
    const query: QueryState = {
      ...BASE,
      search: "acme",
      combine: "or",
      filters: [
        { field: "status", op: "any_of", values: ["open"] },
        { field: "note", op: "not_contains", value: "gift" },
      ],
      group: ["region"],
    };
    const result = await listGridGroups(OPEN_DEF, execute, query);
    expect(calls).toHaveLength(1);
    expect(result).toEqual({
      groups: [
        {
          value: "north",
          label: null,
          count: 30,
          capped: false,
          sums: { total: 900, number: 60 },
        },
        {
          value: "south",
          label: null,
          count: 12,
          capped: false,
          sums: { total: 400, number: 20 },
        },
      ],
      source: "live",
      truncated: false,
    });
  });

  test("more groups than the group limit are cut and flagged", async () => {
    const { execute } = answering(() =>
      Array.from({ length: GROUP_LIMIT + 1 }, (_, at) => ({
        value: `name ${at}`,
        count: 1,
      })),
    );
    const result = await listGridGroups(OPEN_DEF, execute, {
      ...BASE,
      group: ["name"],
    });
    expect(result.groups).toHaveLength(GROUP_LIMIT);
    expect(result.truncated).toBe(true);
  });

  test("an empty cell on a nullable field heads a blank group", async () => {
    const { execute } = answering(() => [
      { value: null, count: 3 },
      { value: "gift", count: 1 },
    ]);
    const result = await listGridGroups(OPEN_DEF, execute, {
      ...BASE,
      group: ["note"],
    });
    expect(result.groups.map((group) => group.value)).toEqual([
      BLANK_GROUP,
      "gift",
    ]);
  });

  test("two levels nest each child under its parent, each parent the sum of its children", async () => {
    const { calls, execute } = answering(() => [
      {
        value: "done",
        subvalue: "north",
        count: 2,
        total_sum: 20,
        number_sum: 2,
      },
      {
        value: "open",
        subvalue: "north",
        count: 5,
        total_sum: 50,
        number_sum: 5,
      },
      {
        value: "open",
        subvalue: "south",
        count: 4,
        total_sum: 40,
        number_sum: 4,
      },
    ]);
    const result = await listGridGroups(OPEN_DEF, execute, {
      ...BASE,
      filters: [
        { field: "created_at", op: "greater_than", value: "2026-01-01" },
      ],
      group: ["status", "region"],
    });
    expect(calls).toHaveLength(1);
    expect(result.source).toBe("live");
    expect(
      result.groups.map((group) => [
        group.value,
        group.count,
        group.sums,
        group.children?.map((child) => [child.value, child.count]),
      ]),
    ).toEqual([
      [
        "open",
        9,
        { total: 90, number: 9 },
        [
          ["north", 5],
          ["south", 4],
        ],
      ],
      ["done", 2, { total: 20, number: 2 }, [["north", 2]]],
    ]);
  });
});

describe("/groups", () => {
  test("the route answers the headers and refuses a query with no group", async () => {
    const { execute } = answering(() => [{ value: "open", count: 1 }]);
    const handler = createGridHandler({
      def: OPEN_DEF,
      execute,
      basePath: "/api/things",
    });
    const get = (path: string) =>
      handler(new Request(`http://grid.test/api/things${path}`));
    const response = await get("/groups?group=status&group=region");
    expect(response.status).toBe(200);
    expect((await get("/groups")).status).toBe(400);
    expect((await get("/groups?group=id")).status).toBe(400);
  });

  test("with every operation not allowed the route is a 400 with group_unindexed and runs nothing", async () => {
    const { calls, execute } = answering(() => []);
    const handler = createGridHandler({
      def: TEST_DEF,
      execute,
      basePath: "/api/things",
    });
    const response = await handler(
      new Request("http://grid.test/api/things/groups?group=status"),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "group_unindexed" });
    expect(calls).toHaveLength(0);
  });
});
