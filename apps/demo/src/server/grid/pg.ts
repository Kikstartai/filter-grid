import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import type { Pool, PoolClient, QueryResultRow } from "pg";

import { QUERY_CANCELED, type SqlExecutor } from "./query-runner";
import { QueryRejected } from "./sql-builder";

const CANCEL_RETRY_MS = 25;
const CANCEL_SQL =
  "SELECT pg_cancel_backend(pid) FROM pg_stat_activity WHERE starts_with(query, $1) AND state = 'active' AND pid <> pg_backend_pid()";

interface Run {
  live: boolean;
}

export function createStatementMarker(): string {
  return `/* qg:${randomUUID()} */`;
}

// A cancel that arrives before the marked statement is active finds nothing, so it tries again until the statement has settled; the marker means it can never cancel another request's statement on a reused connection.
async function cancelStatement(
  pool: Pool,
  marker: string,
  run: Run,
): Promise<void> {
  while (run.live) {
    const result = await pool.query(CANCEL_SQL, [marker]).catch(() => null);
    if (result?.rowCount !== 0) {
      return;
    }
    await delay(CANCEL_RETRY_MS);
  }
}

// A cancel waits for no free connection in a busy pool: it runs on one connection of its own, which closes again once idle.
function createCancelPool(pool: Pool): Pool {
  const PoolOf = pool.constructor as new (options: Pool["options"]) => Pool;
  const cancels = new PoolOf({
    ...pool.options,
    max: 1,
    allowExitOnIdle: true,
  });
  cancels.on("error", () => undefined);
  return cancels;
}

// The pool's connections carry the timeout as a startup parameter, so every statement runs under it with no extra round trip; the executor names it when Postgres cancels.
export interface PgExecutorOptions {
  statementTimeoutMs: number;
  cancels?: Pool;
}

function isCanceled(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === QUERY_CANCELED;
}

export function createPgExecutor(
  pool: Pool,
  { statementTimeoutMs, cancels = createCancelPool(pool) }: PgExecutorOptions,
): SqlExecutor {
  return async <T extends object>(
    query: { text: string; values: unknown[] },
    signal?: AbortSignal,
  ) => {
    signal?.throwIfAborted();
    const client: PoolClient = await pool.connect();
    const marker = createStatementMarker();
    const run: Run = { live: true };
    const cancel = () => {
      void cancelStatement(cancels, marker, run);
    };
    try {
      signal?.throwIfAborted();
      signal?.addEventListener("abort", cancel, { once: true });
      const result = await client.query<T & QueryResultRow>(
        `${marker} ${query.text}`,
        query.values,
      );
      return result.rows;
    } catch (error) {
      // Postgres cancels with one code whether the request was dropped or the timeout fired; only a dropped request has an aborted signal.
      if (isCanceled(error) && !signal?.aborted) {
        throw new QueryRejected("query_timeout", "query_timeout", {
          ms: statementTimeoutMs,
        });
      }
      throw error;
    } finally {
      run.live = false;
      signal?.removeEventListener("abort", cancel);
      client.release();
    }
  };
}
