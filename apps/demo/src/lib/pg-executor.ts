import { Client, Pool } from "pg";

import type { SqlExecutor } from "@kikstart/filter-grid-postgres";
import { createPgExecutor } from "@kikstart/filter-grid-postgres/pg";

const POOL_MAX = 4;
const IDLE_MS = 10_000;
const CONNECT_MS = 5000;
const STATEMENT_MS = 5000;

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

export function createDemoPool(connectionString: string | undefined): Pool {
  const pool = new Pool({
    connectionString: normalizeConnectionString(connectionString),
    max: POOL_MAX,
    idleTimeoutMillis: IDLE_MS,
    connectionTimeoutMillis: CONNECT_MS,
    statement_timeout: STATEMENT_MS,
  });
  // An idle client the server drops emits an error the pool already handles; without a listener it would end the process.
  pool.on("error", () => undefined);
  return pool;
}

let shared: SqlExecutor | null = null;

export const executeSql: SqlExecutor = async <T extends object>(
  query: Parameters<SqlExecutor>[0],
  signal?: AbortSignal,
) => {
  shared ??= createPgExecutor(
    createDemoPool(process.env.FILTER_GRID_DATABASE_URL),
  );
  return shared<T>(query, signal);
};
