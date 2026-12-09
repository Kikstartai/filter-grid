import { setTimeout as delay } from "node:timers/promises";

import type { ClientBase, Pool, PoolClient, QueryResultRow } from "pg";

import type { SqlExecutor } from "@kikstart/filter-grid-sql";

const CANCEL_RETRY_MS = 25;
const CANCEL_SQL =
  "SELECT pg_cancel_backend(pid) FROM pg_stat_activity WHERE starts_with(query, $1) AND state = 'active' AND pid <> pg_backend_pid()";

interface Run {
  live: boolean;
}

interface BackendClient extends ClientBase {
  processID: number | null;
}

const counters = new WeakMap<ClientBase, number>();

// The marker reads no random value or clock, which Next refuses while it prerenders a page; the connection's backend pid keeps it apart from every other connection's.
export function createStatementMarker(client: ClientBase): string {
  const count = (counters.get(client) ?? 0) + 1;
  counters.set(client, count);
  return `/* fg:${(client as BackendClient).processID}-${count} */`;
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

// A cancel waits for no free connection in a busy pool: it runs on one connection of its own, which closes again once idle, and as the login role without the pool's startup settings, since a session set to another role can neither see the login role's statements nor cancel them.
function createCancelPool(pool: Pool): Pool {
  const PoolOf = pool.constructor as new (options: Pool["options"]) => Pool;
  const cancels = new PoolOf({
    ...pool.options,
    options: undefined,
    max: 1,
    allowExitOnIdle: true,
  });
  cancels.on("error", () => undefined);
  return cancels;
}

// The pool's connections carry the timeout as a startup parameter, so every statement runs under it with no extra round trip; Postgres's cancel is rethrown as it came, for the SQL source to name.
export interface PgExecutorOptions {
  cancels?: Pool;
}

export function createPgExecutor(
  pool: Pool,
  { cancels = createCancelPool(pool) }: PgExecutorOptions = {},
): SqlExecutor {
  return async <T extends object>(
    query: { text: string; values: unknown[] },
    signal?: AbortSignal,
  ) => {
    signal?.throwIfAborted();
    const client: PoolClient = await pool.connect();
    const marker = createStatementMarker(client);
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
    } finally {
      run.live = false;
      signal?.removeEventListener("abort", cancel);
      client.release();
    }
  };
}
