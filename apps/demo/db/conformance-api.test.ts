import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Pool } from "pg";

import { createGridSource, type DataSource } from "@kikstart/filter-grid";
import {
  CONFORMANCE_CASES,
  CONFORMANCE_DEF,
  CONFORMANCE_GROUP_CASES,
  CONFORMANCE_GROUP_DEF,
  CONFORMANCE_TIME_ZONE,
  isWriteCase,
  resolveConformanceResult,
  runConformanceCase,
} from "../src/lib/grid-conformance";
import {
  dataApiLanes,
  dataApiOptions,
  dataApiRow,
  dataApiRows,
} from "../src/lib/grid-postgrest";

import { createDataApiClient } from "../src/lib/data-api";
import { signAnonymousToken } from "../src/lib/data-api-token";
import { createDemoPool } from "../src/lib/pg-executor";
import {
  buildConformanceGroupInsert,
  listConformanceInserts,
} from "./conformance-rows";

const RELATION = "conformance_rows";
const GROUP_RELATION = "conformance_group_rows";
const LANE_COUNTS_ONLY = { relation: "", value: "" };

let pool: Pool;
let source: DataSource;
let grouped: DataSource;

beforeAll(async () => {
  pool = createDemoPool(process.env.FILTER_GRID_DATABASE_URL);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("TRUNCATE conformance_rows");
    for (const insert of listConformanceInserts("conformance_rows")) {
      await client.query(insert.text, insert.values);
    }
    await client.query("TRUNCATE conformance_group_rows");
    const groupInsert = buildConformanceGroupInsert("conformance_group_rows");
    await client.query(groupInsert.text, groupInsert.values);
    await client.query("COMMIT");
  } finally {
    client.release();
  }
  const { token } = await signAnonymousToken();
  const dataApi = createDataApiClient(token);
  source = createGridSource(
    CONFORMANCE_DEF,
    {
      getRows: (request, signal) =>
        dataApiRows(dataApi, RELATION, CONFORMANCE_DEF, request, signal),
      getRow: (key, signal) =>
        dataApiRow(dataApi, RELATION, CONFORMANCE_DEF, key, signal),
      getOptions: (field, search, signal) =>
        dataApiOptions(
          dataApi,
          RELATION,
          CONFORMANCE_DEF,
          {},
          field,
          search,
          signal,
        ),
      getLanes: (request, signal) =>
        dataApiLanes(
          dataApi,
          RELATION,
          CONFORMANCE_DEF,
          LANE_COUNTS_ONLY,
          request,
          signal,
        ),
    },
    { timeZone: CONFORMANCE_TIME_ZONE },
  );
  const groupDataApi = createDataApiClient(token);
  grouped = createGridSource(CONFORMANCE_GROUP_DEF, {
    getRows: (request, signal) =>
      dataApiRows(
        groupDataApi,
        GROUP_RELATION,
        CONFORMANCE_GROUP_DEF,
        request,
        signal,
      ),
    getRow: (key, signal) =>
      dataApiRow(
        groupDataApi,
        GROUP_RELATION,
        CONFORMANCE_GROUP_DEF,
        key,
        signal,
      ),
    getOptions: (field, search, signal) =>
      dataApiOptions(
        groupDataApi,
        GROUP_RELATION,
        CONFORMANCE_GROUP_DEF,
        {},
        field,
        search,
        signal,
      ),
  });
});

afterAll(async () => {
  await pool.end();
});

// A move or a save through PostgREST is the application's function, so the write cases run through the functions the SQL package prints in conformance-db.test.ts and on the orders' move function in moves-db.test.ts, and the anonymous role writes nothing here; lane rows embed the grid under a lane relation, which the conformance rows have none of, so they run on the orders in orders-db.test.ts.
describe("the PostgREST source conforms through the Data API", () => {
  for (const item of CONFORMANCE_CASES.filter(
    (item) => !isWriteCase(item) && item.laneRows === undefined,
  )) {
    test(item.name, async () => {
      expect(await runConformanceCase(source, item)).toEqual(
        resolveConformanceResult(item, ["unsupported_character"]),
      );
    });
  }
});

describe("the PostgREST source keeps the same groups past the limit", () => {
  for (const item of CONFORMANCE_GROUP_CASES) {
    test(item.name, async () => {
      expect(await runConformanceCase(grouped, item)).toEqual(
        resolveConformanceResult(item),
      );
    });
  }
});
