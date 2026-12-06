import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Pool } from "pg";

import { createGridSource, type DataSource } from "@kikstart/filter-grid";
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
} from "@kikstart/filter-grid/conformance";
import {
  createPostgrestSource,
  type PostgrestClient,
  type PostgrestResponse,
} from "@kikstart/filter-grid-postgrest";
import {
  createSqlSource,
  printEditFunctionSql,
  printMoveFunctionSql,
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
const MOVE_FUNCTION = "qg_conformance_move";
const EDIT_FUNCTION = "qg_conformance_edit";

const DEF: SqlGridDef = {
  ...CONFORMANCE_DEF,
  relation: RELATION,
};

const TRANSITION_COLUMNS = {
  relation: TRANSITIONS,
  from: "from_status",
  to: "to_status",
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
  const functions = createSqlSource(DEF, execute, {
    edit: { fields: CONFORMANCE_EDITABLE, transitions: TRANSITION_COLUMNS },
  });
  source = createGridSource(DEF, functions, {
    timeZone: CONFORMANCE_TIME_ZONE,
  });
  const called = createPostgrestSource(DEF, createFunctionClient(), {
    relation: RELATION,
    changeLane: { rpc: MOVE_FUNCTION },
    reorderRow: { rpc: MOVE_FUNCTION },
    saveEdits: { rpc: EDIT_FUNCTION },
  });
  viaFunctions = createGridSource(
    DEF,
    {
      ...functions,
      changeLane: called.changeLane,
      reorderRow: called.reorderRow,
      saveEdits: called.saveEdits,
    },
    { timeZone: CONFORMANCE_TIME_ZONE },
  );
  const groupDef: SqlGridDef = {
    ...CONFORMANCE_GROUP_DEF,
    relation: GROUP_RELATION,
  };
  grouped = createGridSource(groupDef, createSqlSource(groupDef, execute));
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
