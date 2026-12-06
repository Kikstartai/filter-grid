import { Client, Pool } from "pg";

import {
  DEFAULT_SQL_LIMITS,
  type SqlExecutor,
} from "@kikstart/filter-grid-sql";

import { createCancelPool, createPgExecutor } from "./pg";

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

const READER_ROLE = "grid_reader";

function toStartupOptions(
  statementTimeoutMs: number | null,
  role: string | null,
): string | undefined {
  const settings = [
    ...(statementTimeoutMs === null
      ? []
      : [`-c statement_timeout=${Math.floor(statementTimeoutMs)}`]),
    ...(role === null ? [] : [`-c role=${role}`]),
  ];
  return settings.length > 0 ? settings.join(" ") : undefined;
}

export function createDemoPool(
  connectionString: string | undefined,
  statementTimeoutMs: number | null = DEFAULT_SQL_LIMITS.statementTimeoutMs,
  role: string | null = null,
): Pool {
  const options = toStartupOptions(statementTimeoutMs, role);
  const pool = new Pool({
    connectionString: normalizeConnectionString(connectionString),
    max: POOL_MAX,
    idleTimeoutMillis: IDLE_MS,
    connectionTimeoutMillis: CONNECT_MS,
    ...(options ? { options } : {}),
  });
  // An idle client the server drops emits an error the pool already handles; without a listener it would end the process.
  pool.on("error", () => undefined);
  return pool;
}

// A session that has set another role can neither see the login role's statements in pg_stat_activity nor cancel them, so cancels run as the login role.
export function createDemoExecutor(
  connectionString: string | undefined,
  statementTimeoutMs: number | null = DEFAULT_SQL_LIMITS.statementTimeoutMs,
  role: string | null = null,
): SqlExecutor {
  const pool = createDemoPool(connectionString, statementTimeoutMs, role);
  return createPgExecutor(
    pool,
    role === null
      ? {}
      : {
          cancels: createCancelPool(
            createDemoPool(connectionString, statementTimeoutMs),
          ),
        },
  );
}

const executors = new Map<string, SqlExecutor>();

// A transaction pooler refuses startup parameters: a pool for one passes null to createDemoPool and runs under the role's timeout; the demo connects directly.
// One pool per statement timeout and role a grid asks for: the demo's grids share one value, so they share one pool.
export function getSqlExecutor(
  statementTimeoutMs: number = DEFAULT_SQL_LIMITS.statementTimeoutMs,
  role: string | null = null,
): SqlExecutor {
  const key = `${statementTimeoutMs}:${role ?? ""}`;
  return async <T extends object>(
    query: Parameters<SqlExecutor>[0],
    signal?: AbortSignal,
  ) => {
    const execute =
      executors.get(key) ??
      createDemoExecutor(
        process.env.FILTER_GRID_DATABASE_URL,
        statementTimeoutMs,
        role,
      );
    executors.set(key, execute);
    return execute<T>(query, signal);
  };
}

export const executeSql: SqlExecutor = getSqlExecutor();

// Every storefront page runs as grid_reader, a role that may read the catalog and write nothing, so a statement the SQL source builds cannot change data.
export const executeReaderSql: SqlExecutor = getSqlExecutor(
  DEFAULT_SQL_LIMITS.statementTimeoutMs,
  READER_ROLE,
);
