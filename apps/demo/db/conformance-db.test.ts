import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Pool } from "pg";

import { createServerSource, type DataSource } from "@kikstart/filter-grid";
import {
  CONFORMANCE_CASES,
  CONFORMANCE_DEF,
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
import {
  CONFORMANCE_COLUMNS,
  listConformanceInserts,
} from "./conformance-rows";

const RELATION = "qg_conformance";

const DEF: SqlGridDef = {
  ...CONFORMANCE_DEF,
  relation: RELATION,
  indexes: CONFORMANCE_DEF.fields.map((field) => ({
    filter: [field.key],
    sort: [field.key],
  })),
};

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
    text: `CREATE TEMPORARY TABLE ${RELATION} (${CONFORMANCE_COLUMNS.join(", ")})`,
    values: [],
  });
  for (const insert of listConformanceInserts(RELATION)) {
    await execute(insert);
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
