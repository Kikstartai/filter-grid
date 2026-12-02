import { Client, Pool } from "pg";

import { createPgExecutor } from "@/server/grid/pg";
import type { SqlExecutor } from "@/server/grid/query-runner";
import { DEFAULT_SERVER_LIMITS } from "@/server/grid/server-def";

const POOL_MAX = 8;
const IDLE_MS = 10_000;
const CONNECT_MS = 5000;

function normalizeConnectionString(value: string | undefined): string {
  if (!value) {
    throw new Error("FILTER_GRID_DATABASE_URL is not set");
  }
  try {
    new Client({ connectionString: value });
  } catch {
    throw new Error(
      "FILTER_GRID_DATABASE_URL is not a valid connection string",
    );
  }
  return value;
}

export function createDemoPool(
  connectionString: string | undefined,
  statementTimeoutMs: number | null = DEFAULT_SERVER_LIMITS.statementTimeoutMs,
): Pool {
  const pool = new Pool({
    connectionString: normalizeConnectionString(connectionString),
    max: POOL_MAX,
    idleTimeoutMillis: IDLE_MS,
    connectionTimeoutMillis: CONNECT_MS,
    ...(statementTimeoutMs === null
      ? {}
      : { options: `-c statement_timeout=${Math.floor(statementTimeoutMs)}` }),
  });
  // An idle client the server drops emits an error the pool already handles; without a listener it would end the process.
  pool.on("error", () => undefined);
  return pool;
}

const executors = new Map<number, SqlExecutor>();

// A transaction pooler refuses startup parameters: a pool for one passes null to createDemoPool and runs under the role's timeout; the demo connects directly.
// One pool per statement timeout a grid asks for: the demo's grids share one value, so they share one pool.
export function getSqlExecutor(
  statementTimeoutMs: number = DEFAULT_SERVER_LIMITS.statementTimeoutMs,
): SqlExecutor {
  return async <T extends object>(
    query: Parameters<SqlExecutor>[0],
    signal?: AbortSignal,
  ) => {
    const known = executors.get(statementTimeoutMs);
    const execute =
      known ??
      createPgExecutor(
        createDemoPool(
          process.env.FILTER_GRID_DATABASE_URL,
          statementTimeoutMs,
        ),
        { statementTimeoutMs },
      );
    executors.set(statementTimeoutMs, execute);
    return execute<T>(query, signal);
  };
}

export const executeSql: SqlExecutor = getSqlExecutor();
