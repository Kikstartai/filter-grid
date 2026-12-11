import { readFileSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Pool, PoolClient } from "pg";

import {
  createGridSource,
  DEFAULT_EDIT_LIMIT,
  normalizeCellEdits,
  type DataSource,
} from "@kikstart/filter-grid";
import {
  drizzleLanes,
  drizzleOptions,
  drizzlePaginate,
  drizzleRow,
} from "@kikstart/filter-grid-drizzle/pg";
import {
  CONFORMANCE_CASES,
  CONFORMANCE_DEF,
  CONFORMANCE_GROUP_CASES,
  CONFORMANCE_GROUP_DEF,
  CONFORMANCE_TIME_ZONE,
  resolveConformanceResult,
  runConformanceCase,
} from "../src/lib/grid-conformance";
import { toGridError } from "../src/lib/database-problem";
import { callEditFunction, callMoveFunction } from "../src/lib/db/grid-writes";
import type { GridDb } from "../src/lib/db/drizzle";
import { createDemoPool } from "../src/lib/db/pool";
import {
  conformance,
  conformanceGroups,
  conformanceTransitions,
} from "../src/lib/db/schema";
import {
  buildConformanceGroupInsert,
  CONFORMANCE_COLUMNS,
  CONFORMANCE_GROUP_COLUMNS,
  listConformanceInserts,
  listTransitionInserts,
} from "./conformance-rows";

const FUNCTIONS = new URL("./conformance-functions.sql", import.meta.url);

let pool: Pool;
let client: PoolClient;
let source: DataSource;
let grouped: DataSource;

async function rethrow<T>(write: Promise<T>): Promise<T> {
  try {
    return await write;
  } catch (error) {
    throw toGridError(error);
  }
}

function createConformanceSource(db: GridDb): DataSource {
  return createGridSource(
    CONFORMANCE_DEF,
    {
      getRows: (request) =>
        drizzlePaginate(db, conformance, CONFORMANCE_DEF, request),
      getRow: (key) => drizzleRow(db, conformance, CONFORMANCE_DEF, key),
      getLanes: async (request) => {
        const answer = await drizzleLanes(
          db,
          conformance,
          CONFORMANCE_DEF,
          request,
        );
        if (!request.includeTransitions) {
          return answer;
        }
        const moves = await db.select().from(conformanceTransitions);
        return {
          ...answer,
          transitions: moves.map(({ from, to }): [string, string] => [
            from,
            to,
          ]),
        };
      },
      getOptions: (field, search) =>
        drizzleOptions(db, conformance, CONFORMANCE_DEF, field, search),
      saveEdits: async (given) => {
        const edits = normalizeCellEdits(CONFORMANCE_DEF, given, {
          editLimit: DEFAULT_EDIT_LIMIT,
        });
        return edits.length === 0
          ? { saved: true, rows: [] }
          : rethrow(
              callEditFunction(db, sql`pg_temp.fg_conformance_edit`, edits),
            );
      },
      moveRow: (intent) =>
        rethrow(
          callMoveFunction(db, sql`pg_temp.fg_conformance_move`, intent.writes),
        ),
    },
    { timeZone: CONFORMANCE_TIME_ZONE },
  );
}

// The tables and the functions live only for the run, in the session's own temporary schema, on one connection, so nothing outlives the test.
beforeAll(async () => {
  pool = createDemoPool(process.env.FILTER_GRID_DATABASE_URL);
  client = await pool.connect();
  await client.query(
    `CREATE TEMPORARY TABLE fg_conformance (${CONFORMANCE_COLUMNS.join(", ")})`,
  );
  await client.query(
    "CREATE TEMPORARY TABLE fg_conformance_transitions (from_status text, to_status text)",
  );
  await client.query(
    `CREATE TEMPORARY TABLE fg_conformance_groups (${CONFORMANCE_GROUP_COLUMNS.join(", ")})`,
  );
  for (const insert of [
    ...listConformanceInserts("fg_conformance"),
    ...listTransitionInserts("fg_conformance_transitions"),
    buildConformanceGroupInsert("fg_conformance_groups"),
  ]) {
    await client.query(insert.text, insert.values);
  }
  await client.query("SET search_path = pg_temp, public");
  await client.query(readFileSync(FUNCTIONS, "utf8"));
  await client.query("RESET search_path");
  const db = drizzle({ client });
  source = createConformanceSource(db);
  grouped = createGridSource(CONFORMANCE_GROUP_DEF, {
    getRows: (request) =>
      drizzlePaginate(db, conformanceGroups, CONFORMANCE_GROUP_DEF, request),
    getRow: (key) =>
      drizzleRow(db, conformanceGroups, CONFORMANCE_GROUP_DEF, key),
    getOptions: (field, search) =>
      drizzleOptions(
        db,
        conformanceGroups,
        CONFORMANCE_GROUP_DEF,
        field,
        search,
      ),
  });
}, 60_000);

afterAll(async () => {
  client.release();
  await pool.end();
});

describe("the Drizzle path conforms", () => {
  for (const item of CONFORMANCE_CASES) {
    test(item.name, async () => {
      expect(await runConformanceCase(source, item)).toEqual(
        resolveConformanceResult(item),
      );
    });
  }
});

describe("the Drizzle path keeps the same groups past the limit", () => {
  for (const item of CONFORMANCE_GROUP_CASES) {
    test(item.name, async () => {
      expect(await runConformanceCase(grouped, item)).toEqual(
        resolveConformanceResult(item),
      );
    });
  }
});
