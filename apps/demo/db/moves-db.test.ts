import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Client } from "pg";

import { SourceError } from "@kikstart/filter-grid";
import {
  createSqlSource,
  type SqlExecutor,
  type SqlQuery,
} from "@kikstart/filter-grid-sql";

import { ORDERS_SERVER_DEF } from "../src/core/orders/orders-server-def";

const SLOW = 60_000;
const TOP = 120;
const ORDER_TRANSITIONS = {
  relation: "order_status_transitions",
  from: "from_code",
  to: "to_code",
};

interface RankRow {
  id: string;
  rank: string;
  status_code: string;
}

const client = new Client({
  connectionString: process.env.FILTER_GRID_DATABASE_URL,
});

// Each case runs as the Data API's anonymous role inside a transaction it rolls back, so the board's real functions run on the real orders and leave them as they were.
async function asAnonymous(run: () => Promise<void>): Promise<void> {
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL ROLE anonymous");
    await run();
  } finally {
    await client.query("ROLLBACK");
  }
}

async function listTop(status?: string): Promise<RankRow[]> {
  const where = status ? "WHERE g.status_code = $1" : "";
  const { rows } = await client.query<RankRow>(
    `SELECT g.id, g.rank::text AS rank, g.status_code FROM orders_grid g ${where} ORDER BY g.rank, g.id LIMIT ${TOP}`,
    status ? [status] : [],
  );
  return rows;
}

async function moveRank(
  id: string,
  after: string | null,
  before: string | null,
  lane: string | null = null,
): Promise<RankRow[]> {
  const { rows } = await client.query<RankRow>(
    "SELECT id, rank::text AS rank, status_code FROM move_order_rank($1, $2, $3, $4)",
    [id, after, before, lane],
  );
  return rows;
}

async function readRefusal(run: () => Promise<unknown>) {
  await client.query("SAVEPOINT refused");
  try {
    await run();
    return null;
  } catch (error) {
    const { message, detail } = error as { message: string; detail?: string };
    return { message, detail: JSON.parse(detail ?? "{}") as unknown };
  } finally {
    await client.query("ROLLBACK TO SAVEPOINT refused");
  }
}

async function readSourceRefusal(run: () => Promise<unknown> | undefined) {
  try {
    await run();
    return null;
  } catch (error) {
    if (error instanceof SourceError) {
      return { code: error.code, params: error.params };
    }
    throw error;
  }
}

function placeAfter(order: string[], id: string, anchor: string): string[] {
  const rest = order.filter((item) => item !== id);
  const at = rest.indexOf(anchor) + 1;
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

beforeAll(async () => {
  await client.connect();
}, SLOW);

afterAll(async () => {
  await client.end();
}, SLOW);

describe("the board's move functions on the orders", () => {
  test(
    "a move writes one row, halfway between the anchor and its neighbour in the whole order",
    () =>
      asAnonymous(async () => {
        const [first, second, , , moving] = await listTop();
        const changed = await moveRank(moving.id, first.id, null);
        expect(changed).toHaveLength(1);
        expect(changed[0].id).toBe(moving.id);
        expect(Number(changed[0].rank)).toBe(
          (Number(first.rank) + Number(second.rank)) / 2,
        );
        const top = await moveRank(second.id, null, first.id);
        expect(Number(top[0].rank)).toBe(Math.ceil(Number(first.rank)) - 1);
      }),
    SLOW,
  );

  test(
    "an unknown moved row is unknown_row, an unknown anchor move_conflict, and an unknown lane row unknown_row",
    () =>
      asAnonymous(async () => {
        const [first] = await listTop();
        const unknown = "00000000-0000-7000-8000-000000000000";
        expect(
          await readRefusal(() => moveRank(unknown, first.id, null)),
        ).toEqual({ message: "unknown_row", detail: { id: unknown } });
        expect(
          await readRefusal(() => moveRank(first.id, unknown, null)),
        ).toEqual({ message: "move_conflict", detail: {} });
        expect(
          await readRefusal(() =>
            client.query("SELECT * FROM move_order_lane($1, 'paid')", [
              unknown,
            ]),
          ),
        ).toEqual({ message: "unknown_row", detail: { id: unknown } });
      }),
    SLOW,
  );

  test(
    "a lane change to the lane the order is in is no step and is allowed",
    () =>
      asAnonymous(async () => {
        const [moving] = await listTop("shipped");
        const { rows } = await client.query<RankRow>(
          "SELECT id, rank::text AS rank, status_code FROM move_order_lane($1, 'shipped')",
          [moving.id],
        );
        expect(rows.map((row) => row.status_code)).toEqual(["shipped"]);
      }),
    SLOW,
  );

  test(
    "moves into one gap until it runs out spread the packed rows, and the order stays as moved",
    () =>
      asAnonymous(async () => {
        const start = await listTop();
        let order = start.map((row) => row.id);
        const anchor = start[10].id;
        let spread = 0;
        for (let step = 0; step < 70; step += 1) {
          const id = start[40 + (step % 30)].id;
          const changed = await moveRank(id, anchor, null);
          expect(changed.length).toBeGreaterThan(0);
          if (changed.length > 1) {
            spread += 1;
          }
          order = placeAfter(order, id, anchor);
        }
        expect(spread).toBeGreaterThan(0);
        const after = await listTop();
        expect(after.map((row) => row.id)).toEqual(order);
        expect(new Set(after.map((row) => row.rank)).size).toBe(after.length);
      }),
    SLOW,
  );

  test(
    "the SQL source writes the same ranks as the orders' function, move for move, spreads included",
    async () => {
      const execute: SqlExecutor = async <T extends object>(sql: SqlQuery) =>
        (await client.query(sql.text, sql.values)).rows as T[];
      const { reorderRow } = createSqlSource(ORDERS_SERVER_DEF, execute, {
        edit: { fields: [], transitions: ORDER_TRANSITIONS },
      });
      const runMoves = async (
        move: (id: string, anchor: string) => Promise<unknown>,
      ) => {
        const start = await listTop();
        for (let step = 0; step < 70; step += 1) {
          await move(start[40 + (step % 30)].id, start[10].id);
        }
        return (await listTop()).map((row) => [row.id, row.rank]);
      };
      let bySql: string[][] = [];
      await client.query("BEGIN");
      try {
        bySql = await runMoves((id, anchor) =>
          Promise.resolve(
            reorderRow?.({ id, index: 0, after: anchor, before: null }),
          ),
        );
      } finally {
        await client.query("ROLLBACK");
      }
      let byFunction: string[][] = [];
      await asAnonymous(async () => {
        byFunction = await runMoves((id, anchor) => moveRank(id, anchor, null));
      });
      expect(bySql.length).toBe(TOP);
      expect(bySql).toEqual(byFunction);
    },
    SLOW,
  );

  test(
    "the SQL source refuses as the orders' functions do",
    async () => {
      const execute: SqlExecutor = async <T extends object>(sql: SqlQuery) =>
        (await client.query(sql.text, sql.values)).rows as T[];
      const source = createSqlSource(ORDERS_SERVER_DEF, execute, {
        edit: { fields: [], transitions: ORDER_TRANSITIONS },
      });
      const unknown = "00000000-0000-7000-8000-000000000000";
      const [moving] = await listTop("pending");
      const [anchor] = await listTop("shipped");
      const refusals: unknown[] = [];
      await client.query("BEGIN");
      try {
        for (const run of [
          () =>
            source.reorderRow?.({
              id: unknown,
              index: 0,
              after: anchor.id,
              before: null,
            }),
          () =>
            source.reorderRow?.({
              id: moving.id,
              index: 0,
              after: unknown,
              before: null,
            }),
          () =>
            source.reorderRow?.({
              id: moving.id,
              index: 0,
              after: anchor.id,
              before: null,
              lane: "shipped",
            }),
          () => source.changeLane?.(moving.id, "shipped"),
        ]) {
          refusals.push(await readSourceRefusal(run));
        }
        expect(
          await source.transitions?.(new AbortController().signal),
        ).toContainEqual(["pending", "paid"]);
      } finally {
        await client.query("ROLLBACK");
      }
      expect(refusals).toEqual([
        { code: "unknown_row", params: { id: unknown } },
        { code: "move_conflict", params: {} },
        { code: "transition_refused", params: { to: "shipped" } },
        { code: "transition_refused", params: { to: "shipped" } },
      ]);
    },
    SLOW,
  );

  test(
    "a move across lanes changes the status, then lands after the anchor in its new lane",
    () =>
      asAnonymous(async () => {
        const [moving] = await listTop("pending");
        const [anchor, next] = await listTop("paid");
        const changed = await moveRank(moving.id, anchor.id, next.id, "paid");
        expect(changed.map((row) => [row.id, row.status_code])).toEqual([
          [moving.id, "paid"],
        ]);
        const lane = (await listTop("paid")).map((row) => row.id);
        expect(lane.slice(0, 3)).toEqual([anchor.id, moving.id, next.id]);
      }),
    SLOW,
  );

  test(
    "a lane the transitions refuse writes neither the lane nor the place",
    () =>
      asAnonymous(async () => {
        const [moving] = await listTop("pending");
        const [anchor] = await listTop("shipped");
        expect(
          await readRefusal(() =>
            moveRank(moving.id, anchor.id, null, "shipped"),
          ),
        ).toEqual({ message: "transition_refused", detail: { to: "shipped" } });
        const [still] = (await listTop("pending")).filter(
          (row) => row.id === moving.id,
        );
        expect(still).toEqual(moving);
      }),
    SLOW,
  );

  test(
    "the anonymous role reads the grid and calls the moves, and writes nothing itself",
    () =>
      asAnonymous(async () => {
        const [first] = await listTop();
        const refused = await readRefusal(() =>
          client.query("UPDATE orders SET note = 'x' WHERE id = $1", [
            first.id,
          ]),
        );
        expect(refused?.message).toContain("permission denied");
      }),
    SLOW,
  );
});
