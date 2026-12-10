import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Client, type Pool } from "pg";

import { defaultQuery } from "@kikstart/filter-grid";
import { QUERY_CANCELED } from "../src/lib/grid-query";
import {
  sqlPaginate,
  type SqlExecutor,
  type SqlGridDef,
} from "../src/lib/grid-sql";
import { createPgExecutor, createStatementMarker } from "../src/lib/pg";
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
      execute = createPgExecutor(pool);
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
          `${createStatementMarker(outside)} ${SHORT_SLEEP.text}`,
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

describe("the storefront's reader executor under an abort signal", () => {
  test("an abort cancels the running statement though the session runs as grid_reader", async () => {
    const execute = createPgExecutor(
      createDemoPool(direct, undefined, "grid_reader"),
    );
    await execute(ONE);
    const controller = new AbortController();
    const started = performance.now();
    setTimeout(() => controller.abort(), ABORT_AFTER_MS);
    const error = await execute(SLEEP, controller.signal).catch(
      (caught: unknown) => caught,
    );
    expect(error).toMatchObject({ code: QUERY_CANCELED });
    expect(performance.now() - started).toBeLessThan(CANCELED_WITHIN_MS);
  }, 30_000);
});

const TIMEOUT_MS = 400;

const SLEEPY_DEF: SqlGridDef = {
  id: "sleepy",
  relation: "fg_sleepy",
  sorts: ["id"],
  fields: [{ key: "id", label: "Id", type: "integer" }],
  defaultSort: [{ field: "id", direction: "asc" }],
};

const SLEEPY_PAGINATION = { grid: SLEEPY_DEF, relation: SLEEPY_DEF.relation };

function readSleepy(execute: SqlExecutor, signal: AbortSignal) {
  return sqlPaginate(
    execute,
    SLEEPY_PAGINATION,
    { ...defaultQuery(SLEEPY_DEF), limit: 10 },
    signal,
  );
}

describe("the grid's statement timeout", () => {
  let pool: Pool;
  let execute: SqlExecutor;

  // The view lives in the session's own temporary schema, on the pool's one connection.
  beforeAll(async () => {
    pool = createDemoPool(direct, TIMEOUT_MS);
    pool.options.max = 1;
    pool.options.idleTimeoutMillis = 0;
    execute = createPgExecutor(pool);
    await execute({
      text: "CREATE TEMPORARY VIEW fg_sleepy AS SELECT 1::bigint AS id FROM pg_sleep(20)",
      values: [],
    });
  });

  afterAll(async () => {
    await pool.end();
  });

  test("a statement past it is cancelled by Postgres and refused by the SQL source as query_timeout", async () => {
    const started = performance.now();
    await expect(
      readSleepy(execute, new AbortController().signal),
    ).rejects.toMatchObject({
      code: "query_timeout",
      params: {},
    });
    expect(performance.now() - started).toBeLessThan(CANCELED_WITHIN_MS);
  }, 30_000);

  test("a user abort under the same timeout stays an abort, never query_timeout", async () => {
    const controller = new AbortController();
    const running = readSleepy(execute, controller.signal);
    setTimeout(() => controller.abort(), 50);
    const error = await running.catch((caught: unknown) => caught);
    expect((error as { code?: string }).code).not.toBe("query_timeout");
  }, 30_000);

  test("a statement within it answers", async () => {
    expect(await execute(ONE)).toEqual([{ one: 1 }]);
  });
});
