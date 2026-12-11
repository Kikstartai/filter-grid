import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Pool } from "pg";

import {
  createGridSource,
  type DataSource,
  type GridFunctions,
} from "@kikstart/filter-grid";
import {
  CONFORMANCE_CASES,
  CONFORMANCE_DEF,
  CONFORMANCE_EDITABLE,
  CONFORMANCE_GROUP_CASES,
  CONFORMANCE_GROUP_DEF,
  CONFORMANCE_TIME_ZONE,
  isWriteCase,
  type ConformanceCase,
  resolveConformanceResult,
  runConformanceCase,
} from "../src/lib/grid-conformance";
import {
  dataApiMoveRow,
  dataApiSaveEdits,
  type PostgrestClient,
  type PostgrestResponse,
} from "../src/lib/grid-postgrest";
import {
  printEditFunctionSql,
  printMoveFunctionSql,
  sqlLanes,
  sqlMoveRow,
  sqlOptions,
  sqlRow,
  sqlRows,
  sqlSaveEdits,
  type SqlExecutor,
  type SqlGridDef,
} from "../src/lib/grid-sql";

import { conformance } from "../src/lib/db/schema";
import { drizzlePaginate } from "@kikstart/filter-grid-drizzle/pg";
import { createPgExecutor } from "../src/lib/pg";
import { createDemoPool } from "../src/lib/pg-executor";
import {
  buildConformanceGroupInsert,
  CONFORMANCE_COLUMNS,
  CONFORMANCE_GROUP_COLUMNS,
  listConformanceInserts,
  listTransitionInserts,
} from "./conformance-rows";

const TABLE = "fg_conformance";
const TRANSITIONS = "fg_conformance_transitions";
const GROUP_RELATION = "fg_conformance_groups";
const MOVE_FUNCTION = "fg_conformance_move";
const EDIT_FUNCTION = "fg_conformance_edit";

const DEF: SqlGridDef = {
  ...CONFORMANCE_DEF,
  table: TABLE,
};

const TRANSITION_COLUMNS = {
  table: TRANSITIONS,
  from: "from_status",
  to: "to_status",
};

const LANES = { transitions: TRANSITION_COLUMNS };

let pool: Pool;
let execute: SqlExecutor;
let source: DataSource;
let viaFunctions: DataSource;
let grouped: DataSource;
let viaDrizzle: DataSource;

// The generated functions answer as PostgREST would call them: the argument as one jsonb, a raised refusal as its code with its params as JSON in the detail.
function createFunctionClient(): PostgrestClient {
  const select = (fn: string) =>
    fn === MOVE_FUNCTION
      ? `SELECT coalesce(jsonb_agg(to_jsonb(f)), '[]'::jsonb) AS answer FROM pg_temp.${fn}($1::jsonb) f`
      : `SELECT pg_temp.${fn}($1::jsonb) AS answer`;
  return {
    from: () => {
      throw new Error("the functions' client only calls functions");
    },
    rpc: async (fn, args) => {
      const [argument] = Object.values(args ?? {});
      try {
        const [row] = await execute<{ answer: unknown }>({
          text: select(fn),
          values: [JSON.stringify(argument)],
        });
        return { data: row.answer, error: null };
      } catch (error) {
        const { code, message, detail } = error as {
          code?: string;
          message: string;
          detail?: string;
        };
        const failed: PostgrestResponse<unknown> = {
          data: null,
          error: { code, message, details: detail ?? null, hint: null },
        };
        return failed;
      }
    },
  };
}

async function createTemporaryFunction(sql: string): Promise<void> {
  await execute({ text: "SET search_path = pg_temp, public", values: [] });
  await execute({ text: sql.slice(0, sql.indexOf("REVOKE")), values: [] });
  await execute({ text: "RESET search_path", values: [] });
}

// The tables and the functions live only for the run, in the session's own temporary schema, so nothing outlives the test.
beforeAll(async () => {
  pool = createDemoPool(process.env.FILTER_GRID_DATABASE_URL);
  pool.options.max = 1;
  pool.options.idleTimeoutMillis = 0;
  execute = createPgExecutor(pool);
  await execute({
    text: `CREATE TEMPORARY TABLE ${TABLE} (${CONFORMANCE_COLUMNS.join(", ")})`,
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
    ...listConformanceInserts(TABLE),
    ...listTransitionInserts(TRANSITIONS),
    buildConformanceGroupInsert(GROUP_RELATION),
  ]) {
    await execute(insert);
  }
  const written = {
    returns: TABLE,
    schema: "pg_temp",
    transitions: TRANSITION_COLUMNS,
    roles: [],
  };
  await createTemporaryFunction(
    printMoveFunctionSql(DEF, { ...written, name: MOVE_FUNCTION }),
  );
  await createTemporaryFunction(
    printEditFunctionSql(DEF, {
      ...written,
      name: EDIT_FUNCTION,
      fields: CONFORMANCE_EDITABLE,
    }),
  );
  const functions: GridFunctions = {
    getRows: (request, signal) =>
      sqlRows(execute, TABLE, CONFORMANCE_DEF, request, signal),
    getRow: (key, signal) =>
      sqlRow(execute, TABLE, CONFORMANCE_DEF, key, signal),
    getLanes: (request, signal) =>
      sqlLanes(execute, TABLE, CONFORMANCE_DEF, LANES, request, signal),
    getOptions: (field, search, signal) =>
      sqlOptions(execute, TABLE, CONFORMANCE_DEF, {}, field, search, signal),
    saveEdits: (edits) =>
      sqlSaveEdits(execute, TABLE, CONFORMANCE_DEF, edits, {
        fields: CONFORMANCE_EDITABLE,
        transitions: TRANSITION_COLUMNS,
      }),
    moveRow: (intent) =>
      sqlMoveRow(execute, TABLE, CONFORMANCE_DEF, intent, {
        transitions: TRANSITION_COLUMNS,
      }),
  };
  source = createGridSource(DEF, functions, {
    timeZone: CONFORMANCE_TIME_ZONE,
  });
  const db = drizzle({ client: pool });
  viaDrizzle = createGridSource(
    DEF,
    {
      ...functions,
      getRows: (request) =>
        drizzlePaginate(db, conformance, CONFORMANCE_DEF, request),
    },
    { timeZone: CONFORMANCE_TIME_ZONE },
  );
  const called = createFunctionClient();
  viaFunctions = createGridSource(
    DEF,
    {
      ...functions,
      moveRow: (intent) =>
        dataApiMoveRow(called, MOVE_FUNCTION, CONFORMANCE_DEF, intent),
      saveEdits: (edits) =>
        dataApiSaveEdits(called, EDIT_FUNCTION, CONFORMANCE_DEF, edits),
    },
    { timeZone: CONFORMANCE_TIME_ZONE },
  );
  const groupDef: SqlGridDef = {
    ...CONFORMANCE_GROUP_DEF,
    table: GROUP_RELATION,
  };
  grouped = createGridSource(groupDef, {
    getRows: (request, signal) =>
      sqlRows(execute, GROUP_RELATION, CONFORMANCE_GROUP_DEF, request, signal),
    getRow: (key, signal) =>
      sqlRow(execute, GROUP_RELATION, CONFORMANCE_GROUP_DEF, key, signal),
    getOptions: (field, search, signal) =>
      sqlOptions(
        execute,
        GROUP_RELATION,
        CONFORMANCE_GROUP_DEF,
        {},
        field,
        search,
        signal,
      ),
  });
}, 60_000);

afterAll(async () => {
  await pool.end();
});

// A rows case reads pages, a group level, the count and the totals, with no lane, option, single row or write.
function isRowsCase(item: ConformanceCase): boolean {
  return (
    !isWriteCase(item) &&
    !item.options &&
    !item.row &&
    item.key === undefined &&
    !item.laneCounts &&
    !item.laneRows
  );
}

describe("the Drizzle path conforms on rows and groups", () => {
  for (const item of CONFORMANCE_CASES.filter(isRowsCase)) {
    test(item.name, async () => {
      expect(await runConformanceCase(viaDrizzle, item)).toEqual(
        resolveConformanceResult(item),
      );
    });
  }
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

// The PostgREST source writes through the functions the SQL package prints, so its write cases run here, through that source, on the same table, read back through the SQL source.
describe("the PostgREST source's generated functions conform", () => {
  for (const item of CONFORMANCE_CASES.filter(isWriteCase)) {
    test(item.name, async () => {
      expect(await runConformanceCase(viaFunctions, item)).toEqual(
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
