import { Client, Pool } from "pg";

export const DEMO_STATEMENT_TIMEOUT_MS = 5000;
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
  statementTimeoutMs: number | null = DEMO_STATEMENT_TIMEOUT_MS,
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
