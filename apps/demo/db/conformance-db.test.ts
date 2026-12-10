import { afterAll, beforeAll, describe, expect, test } from "bun:test";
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
  resolveConformanceResult,
  runConformanceCase,
} from "../src/lib/grid-conformance";
import {
  dataApiMoveRows,
  dataApiSaveEdits,
  type PostgrestClient,
  type PostgrestResponse,
} from "../src/lib/grid-postgrest";
import type { GridPagination } from "../src/lib/grid-query";
import {
  printEditFunctionSql,
  printMoveFunctionSql,
  sqlCount,
  sqlGroups,
  sqlLaneCounts,
  sqlLanes,
  sqlMoveRows,
  sqlOptions,
  sqlPaginate,
  sqlRow,
  sqlSaveEdits,
  sqlTotals,
  sqlTransitions,
  type SqlExecutor,
  type SqlGridDef,
} from "../src/lib/grid-sql";

import { createPgExecutor } from "../src/lib/pg";
import { createDemoPool } from "../src/lib/pg-executor";
import {
  buildConformanceGroupInsert,
  CONFORMANCE_COLUMNS,
  CONFORMANCE_GROUP_COLUMNS,
  listConformanceInserts,
  listTransitionInserts,
} from "./conformance-rows";

const RELATION = "fg_conformance";
const TRANSITIONS = "fg_conformance_transitions";
const GROUP_RELATION = "fg_conformance_groups";
const MOVE_FUNCTION = "fg_conformance_move";
const EDIT_FUNCTION = "fg_conformance_edit";

const DEF: SqlGridDef = {
  ...CONFORMANCE_DEF,
  relation: RELATION,
};

const TRANSITION_COLUMNS = {
  relation: TRANSITIONS,
  from: "from_status",
  to: "to_status",
};

const PAGINATION: GridPagination = {
  grid: CONFORMANCE_DEF,
  relation: RELATION,
  transitions: TRANSITION_COLUMNS,
};

const GROUP_PAGINATION: GridPagination = {
  grid: CONFORMANCE_GROUP_DEF,
  relation: GROUP_RELATION,
};

let pool: Pool;
let execute: SqlExecutor;
let source: DataSource;
let viaFunctions: DataSource;
let grouped: DataSource;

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
  const written = {
    returns: RELATION,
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
    rows: (request, signal) =>
      sqlPaginate(execute, PAGINATION, request, signal),
    row: (key, signal) => sqlRow(execute, PAGINATION, key, signal),
    count: (query, signal) => sqlCount(execute, PAGINATION, query, signal),
    laneCounts: (request, signal) =>
      sqlLaneCounts(execute, PAGINATION, request, signal),
    laneRows: (request, signal) =>
      sqlLanes(execute, PAGINATION, request, signal),
    totals: (query, signal) => sqlTotals(execute, PAGINATION, query, signal),
    options: (field, search, signal) =>
      sqlOptions(execute, PAGINATION, field, search, signal),
    groups: (query, signal) => sqlGroups(execute, PAGINATION, query, signal),
    saveEdits: (edits) =>
      sqlSaveEdits(execute, PAGINATION, edits, {
        fields: CONFORMANCE_EDITABLE,
      }),
    changeLane: (writes) => sqlMoveRows(execute, PAGINATION, writes),
    transitions: (signal) => sqlTransitions(execute, PAGINATION, signal),
    reorderRow: (writes) => sqlMoveRows(execute, PAGINATION, writes),
  };
  source = createGridSource(DEF, functions, {
    timeZone: CONFORMANCE_TIME_ZONE,
  });
  const called = createFunctionClient();
  viaFunctions = createGridSource(
    DEF,
    {
      ...functions,
      changeLane: (writes) =>
        dataApiMoveRows(called, MOVE_FUNCTION, PAGINATION, writes),
      reorderRow: (writes) =>
        dataApiMoveRows(called, MOVE_FUNCTION, PAGINATION, writes),
      saveEdits: (edits) =>
        dataApiSaveEdits(called, EDIT_FUNCTION, PAGINATION, edits),
    },
    { timeZone: CONFORMANCE_TIME_ZONE },
  );
  const groupDef: SqlGridDef = {
    ...CONFORMANCE_GROUP_DEF,
    relation: GROUP_RELATION,
  };
  grouped = createGridSource(groupDef, {
    rows: (request, signal) =>
      sqlPaginate(execute, GROUP_PAGINATION, request, signal),
    row: (key, signal) => sqlRow(execute, GROUP_PAGINATION, key, signal),
    count: (query, signal) =>
      sqlCount(execute, GROUP_PAGINATION, query, signal),
    totals: (query, signal) =>
      sqlTotals(execute, GROUP_PAGINATION, query, signal),
    options: (field, search, signal) =>
      sqlOptions(execute, GROUP_PAGINATION, field, search, signal),
    groups: (query, signal) =>
      sqlGroups(execute, GROUP_PAGINATION, query, signal),
  });
}, 60_000);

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
