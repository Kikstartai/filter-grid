import { SourceError } from "@kikstart/filter-grid";
import { describe, expect, test } from "bun:test";

import {
  BLANK_GROUP,
  defaultQuery,
  GROUP_LIMIT,
  type QueryState,
} from "@kikstart/filter-grid";

import { TEST_DEF, offerAll } from "./sql-def.fixture.ts";
import {
  createSqlSource,
  listGridGroups,
  type SqlExecutor,
} from "./sql-source.ts";
import { buildGroupSql, type SqlQuery } from "./sql.ts";
import type { SqlGridDef } from "./sql-def.ts";

const BASE = defaultQuery(TEST_DEF);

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
    const sql = buildGroupSql(TEST_DEF, {
      ...BASE,
      group: ["region"],
      filters: [{ field: "status", op: "in", values: ["open"] }],
    });
    expect(sql.text).toBe(
      "SELECT NULLIF(t.region, '')::text AS value, count(*)::float8 AS count, coalesce(sum(t.total), 0)::float8 AS total_sum, coalesce(sum(t.number), 0)::float8 AS number_sum FROM things t WHERE t.status = $1::text GROUP BY NULLIF(t.region, '')::text ORDER BY count(*) DESC, NULLIF(t.region, '')::text COLLATE pg_c_utf8 ASC NULLS LAST LIMIT 201",
    );
    expect(sql.values).toEqual(["open"]);
  });

  test("with two keys the statement groups by the first", () => {
    const sql = buildGroupSql(TEST_DEF, {
      ...BASE,
      group: ["status", "region"],
    });
    expect(sql.text).toContain("GROUP BY NULLIF(t.status, '')::text ORDER BY");
    expect(sql.text).not.toContain("region");
  });

  test("a lookup field also reads its label", () => {
    const def: SqlGridDef = offerAll({
      ...TEST_DEF,
      fields: TEST_DEF.fields.map((field) =>
        field.key === "region"
          ? { ...field, options: undefined, lookup: { labelField: "name" } }
          : field,
      ),
    });
    expect(buildGroupSql(def, { ...BASE, group: ["region"] }).text).toContain(
      "min(t.name::text COLLATE pg_c_utf8) AS label",
    );
  });

  test("a group runs on any declared field with no index of its own, and a query with no group is refused", () => {
    expect(
      buildGroupSql(TEST_DEF, { ...defaultQuery(TEST_DEF), group: ["status"] })
        .text,
    ).toContain("GROUP BY NULLIF(t.status, '')::text ORDER BY count(*) DESC");
    expect(() => buildGroupSql(TEST_DEF, BASE)).toThrow(SourceError);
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
        { field: "status", op: "in", values: ["open"] },
        { field: "note", op: "not_contains", value: "gift" },
      ],
      group: ["region"],
    };
    const result = await listGridGroups(TEST_DEF, execute, query);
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
    const result = await listGridGroups(TEST_DEF, execute, {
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
    const result = await listGridGroups(TEST_DEF, execute, {
      ...BASE,
      group: ["note"],
    });
    expect(result.groups.map((group) => group.value)).toEqual([
      BLANK_GROUP,
      "gift",
    ]);
  });

  test("with two keys it answers the first level only, and a parent's children are their own request", async () => {
    const { calls, execute } = answering(() => [
      { value: "open", count: 12, total_sum: 120, number_sum: 12 },
    ]);
    const result = await listGridGroups(TEST_DEF, execute, {
      ...BASE,
      group: ["status", "region"],
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].text).not.toContain("region");
    expect(result.groups).toEqual([
      {
        value: "open",
        label: null,
        count: 12,
        capped: false,
        sums: { total: 120, number: 12 },
      },
    ]);
  });
});

describe("the source's groups", () => {
  const signal = new AbortController().signal;

  test("answers the headers and refuses a query with no group", async () => {
    const { execute } = answering(() => [{ value: "open", count: 1 }]);
    const { groups } = createSqlSource(TEST_DEF, execute);
    const result = await groups?.({ ...BASE, group: ["status"] }, signal);
    expect(result).toMatchObject({
      groups: [{ value: "open", count: 1 }],
      truncated: false,
    });
    await expect(groups?.(BASE, signal)).rejects.toThrow(SourceError);
  });

  test("groups on a def with no index for the group field", async () => {
    const { calls, execute } = answering(() => [{ value: "open", count: 1 }]);
    const { groups } = createSqlSource(TEST_DEF, execute);
    await groups?.({ ...BASE, group: ["note"] }, signal);
    expect(calls).toHaveLength(1);
    expect(calls[0].text).toContain("GROUP BY NULLIF(t.note, '')::text");
  });
});
