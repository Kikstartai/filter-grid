import {
  BLANK_GROUP,
  defaultQuery,
  GROUP_LIMIT,
  type GroupLevel,
  type QueryState,
  type RowsAnswer,
  SourceError,
} from "@kikstart/filter-grid";
import { describe, expect, test } from "bun:test";

import { TEST_DEF, offerAll, recordingExecutor } from "./sql-def.fixture";
import { sqlRows } from "./sql-reads";
import { buildGroupSql } from "./sql";
import type { SqlGridDef } from "./sql-def";

const BASE = defaultQuery(TEST_DEF);
const TABLE = TEST_DEF.relation;

function toGroupLevel(answer: RowsAnswer): GroupLevel {
  if (!("groups" in answer)) {
    throw new Error("expected a group level");
  }
  return answer;
}

describe("buildGroupSql", () => {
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
    ).toContain("GROUP BY NULLIF(t.status, '') ORDER BY count(*) DESC");
    expect(() => buildGroupSql(TEST_DEF, BASE)).toThrow(SourceError);
  });
});

describe("live group headers", () => {
  test("one level reads every header exactly, beside the search and Match any", async () => {
    const { sent, execute } = recordingExecutor(() => [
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
    const result = await sqlRows(execute, TABLE, TEST_DEF, {
      ...query,
      limit: 0,
      want: {},
    });
    expect(sent).toHaveLength(1);
    expect(result).toEqual({
      groups: [
        {
          value: "north",
          label: null,
          count: 30,
          sums: { total: 900, number: 60 },
        },
        {
          value: "south",
          label: null,
          count: 12,
          sums: { total: 400, number: 20 },
        },
      ],
      truncated: false,
    });
  });

  test("more groups than the group limit are cut and flagged", async () => {
    const { execute } = recordingExecutor(() =>
      Array.from({ length: GROUP_LIMIT + 1 }, (_, at) => ({
        value: `name ${at}`,
        count: 1,
      })),
    );
    const result = toGroupLevel(
      await sqlRows(execute, TABLE, TEST_DEF, {
        ...BASE,
        group: ["name"],
        limit: 0,
        want: {},
      }),
    );
    expect(result.groups).toHaveLength(GROUP_LIMIT);
    expect(result.truncated).toBe(true);
  });

  test("an empty cell on a nullable field heads a blank group", async () => {
    const { execute } = recordingExecutor(() => [
      { value: null, count: 3 },
      { value: "gift", count: 1 },
    ]);
    const result = toGroupLevel(
      await sqlRows(execute, TABLE, TEST_DEF, {
        ...BASE,
        group: ["note"],
        limit: 0,
        want: {},
      }),
    );
    expect(result.groups.map((group) => group.value)).toEqual([
      BLANK_GROUP,
      "gift",
    ]);
  });
});

describe("the source's groups", () => {
  const signal = new AbortController().signal;

  test("answers the headers, and a query with no group answers rows", async () => {
    const { execute } = recordingExecutor(() => [{ value: "open", count: 1 }]);
    const result = await sqlRows(
      execute,
      TABLE,
      TEST_DEF,
      { ...BASE, group: ["status"], limit: 0, want: {} },
      signal,
    );
    expect(result).toMatchObject({
      groups: [{ value: "open", count: 1 }],
      truncated: false,
    });
    const rows = await sqlRows(
      execute,
      TABLE,
      TEST_DEF,
      { ...BASE, limit: 10, want: {} },
      signal,
    );
    expect("groups" in rows).toBe(false);
  });
});
