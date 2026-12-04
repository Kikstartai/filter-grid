import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Pool } from "pg";

import { createServerSource, type DataSource } from "@kikstart/filter-grid";
import {
  CONFORMANCE_CASES,
  CONFORMANCE_DEF,
  CONFORMANCE_ROWS,
  CONFORMANCE_TIME_ZONE,
  resolveConformanceResult,
  runConformanceCase,
} from "@kikstart/filter-grid/conformance";
import {
  createSqlSource,
  type SqlExecutor,
  type SqlGridDef,
} from "@kikstart/filter-grid-sql";

import { createPgExecutor } from "../src/lib/pg";
import { createDemoPool } from "../src/lib/pg-executor";

const RELATION = "qg_conformance";

const DEF: SqlGridDef = {
  ...CONFORMANCE_DEF,
  relation: RELATION,
  indexes: CONFORMANCE_DEF.fields.map((field) => ({
    filter: [field.key],
    sort: [field.key],
  })),
};

const COLUMNS = [
  "id bigint PRIMARY KEY",
  "name text NOT NULL",
  "note text",
  "status text NOT NULL",
  "tag text",
  "qty bigint",
  "amount bigint NOT NULL",
  "day date",
  "at timestamptz NOT NULL",
  "labels text[]",
];

const NAMES = COLUMNS.map((column) => column.split(" ")[0]);

let pool: Pool;
let execute: SqlExecutor;
let source: DataSource;

// The table lives only for the run, in the session's own temporary schema, so nothing outlives the test.
beforeAll(async () => {
  pool = createDemoPool(process.env.FILTER_GRID_DATABASE_URL);
  pool.options.max = 1;
  pool.options.idleTimeoutMillis = 0;
  execute = createPgExecutor(pool);
  await execute({
    text: `CREATE TEMPORARY TABLE ${RELATION} (${COLUMNS.join(", ")})`,
    values: [],
  });
  for (const row of CONFORMANCE_ROWS) {
    await execute({
      text: `INSERT INTO ${RELATION} (${NAMES.join(", ")}) VALUES (${NAMES.map((_, at) => `$${at + 1}`).join(", ")})`,
      values: NAMES.map((name) => {
        const value = row[name];
        return value === null || Array.isArray(value) ? value : String(value);
      }),
    });
  }
  source = createServerSource(DEF, createSqlSource(DEF, execute), {
    timeZone: CONFORMANCE_TIME_ZONE,
  });
});

afterAll(async () => {
  await pool.end();
});

describe("the SQL source conforms", () => {
  for (const item of CONFORMANCE_CASES) {
    test(item.name, async () => {
      expect(await runConformanceCase(source, item)).toEqual(
        resolveConformanceResult(item),
      );
    });
  }
});
