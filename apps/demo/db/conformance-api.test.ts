import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Pool } from "pg";

import { createGridSource, type DataSource } from "@kikstart/filter-grid";
import {
  CONFORMANCE_CASES,
  CONFORMANCE_DEF,
  CONFORMANCE_TIME_ZONE,
  isMoveCase,
  resolveConformanceResult,
  runConformanceCase,
} from "@kikstart/filter-grid/conformance";
import { createPostgrestSource } from "@kikstart/filter-grid-postgrest";

import { createDataApiClient } from "../src/lib/data-api";
import { signAnonymousToken } from "../src/lib/data-api-token";
import { createDemoPool } from "../src/lib/pg-executor";
import { listConformanceInserts } from "./conformance-rows";

let pool: Pool;
let source: DataSource;

beforeAll(async () => {
  pool = createDemoPool(process.env.FILTER_GRID_DATABASE_URL);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("TRUNCATE conformance_rows");
    for (const insert of listConformanceInserts("conformance_rows")) {
      await client.query(insert.text, insert.values);
    }
    await client.query("COMMIT");
  } finally {
    client.release();
  }
  const { token } = await signAnonymousToken();
  source = createGridSource(
    CONFORMANCE_DEF,
    createPostgrestSource(CONFORMANCE_DEF, createDataApiClient(token), {
      relation: "conformance_rows",
    }),
    { timeZone: CONFORMANCE_TIME_ZONE },
  );
});

afterAll(async () => {
  await pool.end();
});

// A move through PostgREST is the application's function, so the move cases run on the orders' functions in moves-db.test.ts, and the anonymous role writes nothing here.
describe("the PostgREST source conforms through the Data API", () => {
  for (const item of CONFORMANCE_CASES.filter((item) => !isMoveCase(item))) {
    test(item.name, async () => {
      expect(await runConformanceCase(source, item)).toEqual(
        resolveConformanceResult(item, ["unsupported_character"]),
      );
    });
  }
});
