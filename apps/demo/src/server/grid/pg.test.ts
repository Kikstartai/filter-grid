import { describe, expect, test } from "bun:test";

import type { Pool } from "pg";

import { createPgExecutor } from "./pg";
import { QueryRejected } from "./sql-builder";

interface FakeCalls {
  queries: { text: string; values: unknown[] }[];
  cancels: unknown[][];
  released: number;
}

function createFakePool(settle: (text: string) => Promise<object[]>) {
  const calls: FakeCalls = { queries: [], cancels: [], released: 0 };
  const pool = {
    connect: async () => ({
      query: async (text: string, values: unknown[]) => {
        calls.queries.push({ text, values });
        return { rows: await settle(text) };
      },
      release: () => {
        calls.released += 1;
      },
    }),
    query: async (_text: string, values: unknown[]) => {
      calls.cancels.push(values);
      return { rowCount: 1 };
    },
  } as unknown as Pool;
  return { pool, calls };
}

describe("createPgExecutor", () => {
  test("runs each statement with its values on a pooled client, marked so it can be found, and releases the client", async () => {
    const { pool, calls } = createFakePool(async () => [{ count: 3 }]);
    const execute = createPgExecutor(pool, {
      statementTimeoutMs: 5000,
      cancels: pool,
    });
    const rows = await execute<{ count: number }>({
      text: "SELECT count(*) FROM things WHERE id = $1",
      values: ["a"],
    });
    expect(rows).toEqual([{ count: 3 }]);
    expect(calls.queries[0].text).toMatch(
      /^\/\* qg:[0-9a-f-]{36} \*\/ SELECT count\(\*\) FROM things WHERE id = \$1$/,
    );
    expect(calls.queries[0].values).toEqual(["a"]);
    expect(calls.queries).toHaveLength(1);
    expect(calls.released).toBe(1);
  });

  test("an aborted request cancels its own marked statement and still releases the client", async () => {
    let finish: (rows: object[]) => void = () => undefined;
    const { pool, calls } = createFakePool(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const execute = createPgExecutor(pool, {
      statementTimeoutMs: 5000,
      cancels: pool,
    });
    const controller = new AbortController();
    const running = execute(
      { text: "SELECT pg_sleep(10)", values: [] },
      controller.signal,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    controller.abort();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const marker = calls.queries[0].text.slice(
      0,
      calls.queries[0].text.indexOf("*/") + 2,
    );
    expect(calls.cancels).toEqual([[marker]]);
    finish([]);
    await running;
    expect(calls.released).toBe(1);
  });

  test("a request already aborted connects to nothing", async () => {
    const { pool, calls } = createFakePool(async () => []);
    const controller = new AbortController();
    controller.abort();
    await expect(
      createPgExecutor(pool, { statementTimeoutMs: 5000, cancels: pool })(
        { text: "SELECT 1", values: [] },
        controller.signal,
      ),
    ).rejects.toBeDefined();
    expect(calls.queries).toHaveLength(0);
  });

  test("a cancel while the request is still live is the statement timeout, as a refusal with its ms", async () => {
    const { pool, calls } = createFakePool(async () => {
      throw Object.assign(new Error("canceling statement"), { code: "57014" });
    });
    const error = await createPgExecutor(pool, {
      statementTimeoutMs: 1500,
      cancels: pool,
    })({ text: "SELECT 1", values: [] }, new AbortController().signal).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(QueryRejected);
    expect(error).toMatchObject({
      error: "query_timeout",
      code: "query_timeout",
      params: { ms: 1500 },
    });
    expect(calls.released).toBe(1);
  });

  test("a cancel after the request was aborted rethrows the original error", async () => {
    const controller = new AbortController();
    const canceled = Object.assign(new Error("canceling statement"), {
      code: "57014",
    });
    const { pool } = createFakePool(async () => {
      controller.abort();
      throw canceled;
    });
    const error = await createPgExecutor(pool, {
      statementTimeoutMs: 1500,
      cancels: pool,
    })({ text: "SELECT 1", values: [] }, controller.signal).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBe(canceled);
  });
});
