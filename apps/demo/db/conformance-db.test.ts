import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Pool } from "pg";

import { createGridSource, type DataSource } from "@kikstart/filter-grid";
import {
  CONFORMANCE_CASES,
  CONFORMANCE_DEF,
  CONFORMANCE_GROUP_CASES,
  CONFORMANCE_GROUP_DEF,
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
  buildConformanceGroupInsert,
  CONFORMANCE_COLUMNS,
  CONFORMANCE_GROUP_COLUMNS,
  listConformanceInserts,
  listTransitionInserts,
} from "./conformance-rows";

const RELATION = "qg_conformance";
const TRANSITIONS = "qg_conformance_transitions";
const GROUP_RELATION = "qg_conformance_groups";

const DEF: SqlGridDef = {
  ...CONFORMANCE_DEF,
  relation: RELATION,
};

let pool: Pool;
let execute: SqlExecutor;
let source: DataSource;
let grouped: DataSource;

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
  await execute({
    text: `CREATE TEMPORARY TABLE ${TRANSITIONS} (from_status text, to_status text)`,
    values: [],
  });
  await execute({
    text: `CREATE TEMPORARY TABLE ${GROUP_RELATION} (${CONFORMANCE_GROUP_COLUMNS.join(", ")})`,
    values: [],
  });
  for (const insert of [
    ...listConformanceInserts(RELATION),
    ...listTransitionInserts(TRANSITIONS),
    buildConformanceGroupInsert(GROUP_RELATION),
  ]) {
    await execute(insert);
  }
  const functions = createSqlSource(DEF, execute, {
    edit: {
      fields: [],
      transitions: {
        relation: TRANSITIONS,
        from: "from_status",
        to: "to_status",
      },
    },
  });
  source = createGridSource(DEF, functions, {
    timeZone: CONFORMANCE_TIME_ZONE,
  });
  const groupDef: SqlGridDef = {
    ...CONFORMANCE_GROUP_DEF,
    relation: GROUP_RELATION,
  };
  grouped = createGridSource(groupDef, createSqlSource(groupDef, execute));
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

describe("the SQL source keeps the same groups past the limit", () => {
  for (const item of CONFORMANCE_GROUP_CASES) {
    test(item.name, async () => {
      expect(await runConformanceCase(grouped, item)).toEqual(
        resolveConformanceResult(item),
      );
    });
  }
});
