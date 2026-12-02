import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Client } from "pg";

import type { Pool } from "pg";

import {
  QUERY_CANCELED,
  type SqlExecutor,
} from "../src/server/grid/query-runner";
import { createPgExecutor, createStatementMarker } from "../src/server/grid/pg";
import { createDemoPool } from "../src/lib/pg-executor";

const SLEEP = { text: "SELECT pg_sleep(20)", values: [] };
const SHORT_SLEEP = { text: "SELECT 1 AS done FROM pg_sleep(2)", values: [] };
const ONE = { text: "SELECT 1 AS one", values: [] };
const ABORT_AFTER_MS = 500;
const CANCELED_WITHIN_MS = 5000;
const STOPPED_EARLY_MS = 2000;

const direct = process.env.FILTER_GRID_DATABASE_URL ?? "";

function getNeonPooledUrl(connectionString: string): string | null {
  const url = new URL(connectionString);
  const [first, ...rest] = url.hostname.split(".");
  if (!url.hostname.endsWith(".neon.tech") || first.endsWith("-pooler")) {
    return null;
  }
  url.hostname = [`${first}-pooler`, ...rest].join(".");
  return url.toString();
}

const connections: { name: string; url: string; pooled: boolean }[] = [
  { name: "a direct connection", url: direct, pooled: false },
];
const pooled = getNeonPooledUrl(direct);
if (pooled) {
  connections.push({
    name: "Neon's transaction pooler",
    url: pooled,
    pooled: true,
  });
}

async function abortMidQuery(execute: SqlExecutor): Promise<number> {
  const controller = new AbortController();
  const started = performance.now();
  const running = execute(SLEEP, controller.signal);
  setTimeout(() => controller.abort(), ABORT_AFTER_MS);
  await expect(running).rejects.toMatchObject({ code: QUERY_CANCELED });
  return performance.now() - started;
}

for (const { name, url, pooled: viaPooler } of connections) {
  describe(`the pg executor under an abort signal, on ${name}`, () => {
    let pool: Pool;
    let execute: SqlExecutor;

    beforeAll(async () => {
      pool = createDemoPool(url, viaPooler ? null : undefined);
      execute = createPgExecutor(pool, { statementTimeoutMs: 5000 });
      await Promise.all([execute(ONE), execute(ONE)]);
    });

    afterAll(async () => {
      await pool.end();
    });

    test("an abort cancels the running statement on the server", async () => {
      expect(await abortMidQuery(execute)).toBeLessThan(CANCELED_WITHIN_MS);
    }, 30_000);

    test("a cancel hits only its own statement in the pool", async () => {
      const other = execute<{ done: number }>(SHORT_SLEEP);
      await abortMidQuery(execute);
      expect(await other).toEqual([{ done: 1 }]);
    }, 30_000);

    test("a statement on another connection under another marker is untouched", async () => {
      const outside = new Client({ connectionString: url });
      await outside.connect();
      try {
        const other = outside.query<{ done: number }>(
          `${createStatementMarker()} ${SHORT_SLEEP.text}`,
        );
        await abortMidQuery(execute);
        expect((await other).rows).toEqual([{ done: 1 }]);
      } finally {
        await outside.end();
      }
    }, 30_000);

    test("a signal aborted before the call runs nothing", async () => {
      const started = performance.now();
      await expect(execute(SLEEP, AbortSignal.abort())).rejects.toMatchObject({
        name: "AbortError",
      });
      expect(performance.now() - started).toBeLessThan(ABORT_AFTER_MS);
    });

    test("an abort while the client connects still stops the statement", async () => {
      const controller = new AbortController();
      const started = performance.now();
      const running = execute(SLEEP, controller.signal);
      setTimeout(() => controller.abort(), 1);
      await expect(running).rejects.toBeDefined();
      expect(performance.now() - started).toBeLessThan(STOPPED_EARLY_MS);
    });

    test("the pool answers after the cancels", async () => {
      const signal = new AbortController().signal;
      expect(await execute(ONE, signal)).toEqual([{ one: 1 }]);
      expect(await execute(ONE)).toEqual([{ one: 1 }]);
    });
  });
}

describe("the grid's statement timeout", () => {
  const TIMEOUT_MS = 400;
  let pool: Pool;
  let execute: SqlExecutor;

  beforeAll(async () => {
    pool = createDemoPool(direct, TIMEOUT_MS);
    execute = createPgExecutor(pool, { statementTimeoutMs: TIMEOUT_MS });
    await execute(ONE);
  });

  afterAll(async () => {
    await pool.end();
  });

  test("a statement past it is cancelled by Postgres and refused as query_timeout", async () => {
    const started = performance.now();
    await expect(execute(SLEEP)).rejects.toMatchObject({
      code: "query_timeout",
      params: { ms: TIMEOUT_MS },
    });
    expect(performance.now() - started).toBeLessThan(CANCELED_WITHIN_MS);
  }, 30_000);

  test("a user abort under the same timeout stays an abort, never query_timeout", async () => {
    const controller = new AbortController();
    const running = execute(SLEEP, controller.signal);
    setTimeout(() => controller.abort(), 50);
    const error = await running.catch((caught: unknown) => caught);
    expect((error as { code?: string }).code).not.toBe("query_timeout");
  }, 30_000);

  test("a statement within it answers", async () => {
    expect(await execute(ONE)).toEqual([{ one: 1 }]);
  });
});
