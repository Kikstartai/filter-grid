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
import { createPostgrestSource } from "@kikstart/filter-grid-postgrest";

import { createDataApiClient } from "../src/lib/data-api";
import { signAnonymousToken } from "../src/lib/data-api-token";
import { createDemoPool } from "../src/lib/pg-executor";

const NAMES = [
  "id",
  "name",
  "note",
  "status",
  "tag",
  "qty",
  "amount",
  "day",
  "at",
  "labels",
];

let pool: Pool;
let source: DataSource;

// The rows are written as the owner and read back through the Data API as the anonymous role, which may only read them.
beforeAll(async () => {
  pool = createDemoPool(process.env.FILTER_GRID_DATABASE_URL);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("TRUNCATE conformance_rows");
    for (const row of CONFORMANCE_ROWS) {
      await client.query(
        `INSERT INTO conformance_rows (${NAMES.join(", ")}) VALUES (${NAMES.map((_, at) => `$${at + 1}`).join(", ")})`,
        NAMES.map((name) => {
          const value = row[name];
          return value === null || Array.isArray(value) ? value : String(value);
        }),
      );
    }
    await client.query("COMMIT");
  } finally {
    client.release();
  }
  const { token } = await signAnonymousToken();
  source = createServerSource(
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

describe("the PostgREST source conforms through the Data API", () => {
  for (const item of CONFORMANCE_CASES) {
    test(item.name, async () => {
      expect(await runConformanceCase(source, item)).toEqual(
        resolveConformanceResult(item),
      );
    });
  }
});
