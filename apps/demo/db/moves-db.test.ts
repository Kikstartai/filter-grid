import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Client } from "pg";

import {
  createGridSource,
  defaultQuery,
  MOVE_WRITES_MAX,
  planRowMove,
  SourceError,
  type DataSource,
  type GridFunctions,
  type GridRow,
  type MoveWrite,
  type RowMove,
} from "@kikstart/filter-grid";
import { dataApiMoveRow } from "../src/lib/grid-postgrest";
import {
  sqlLanes,
  sqlMoveRow,
  sqlOptions,
  sqlRow,
  sqlRows,
  sqlSaveEdits,
  type SqlExecutor,
  type SqlQuery,
} from "../src/lib/grid-sql";

import { ORDERS_GRID_DEF } from "../src/core/orders/orders-grid-def";
import { ORDERS_SERVER_DEF } from "../src/core/orders/orders-server-def";
import { createDataApiClient } from "../src/lib/data-api";
import { signAnonymousToken } from "../src/lib/data-api-token";
import { ORDERS_TRANSITIONS } from "../src/core/orders/orders-tables";

const SLOW = 60_000;
const TABLE = ORDERS_SERVER_DEF.table;
const TOP = 120;
const UNKNOWN = "00000000-0000-7000-8000-000000000000";
const MANUAL = {
  ...defaultQuery(ORDERS_SERVER_DEF),
  sort: [{ field: "rank", direction: "asc" as const }],
};

interface RankRow {
  id: string;
  rank: string;
  status_code: string;
}

const client = new Client({
  connectionString: process.env.FILTER_GRID_DATABASE_URL,
});

// Each case runs as the Data API's anonymous role inside a transaction it rolls back, so the board's real function runs on the real orders and leaves them as they were.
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

// A board move plans within one lane, so the shared orders may tie across lanes; a move that needs a gap goes after the first row ranked below its next one.
function findGap(rows: RankRow[]): number {
  return rows.findIndex(
    (row, at) =>
      at + 1 < rows.length && Number(row.rank) < Number(rows[at + 1].rank),
  );
}

function toGridRow(row: RankRow): GridRow {
  return { id: row.id, rank: Number(row.rank), status_code: row.status_code };
}

async function moveOrders(writes: unknown): Promise<RankRow[]> {
  const { rows } = await client.query<RankRow>(
    "SELECT id, rank::text AS rank, status_code FROM move_orders($1::jsonb)",
    [JSON.stringify(writes)],
  );
  return rows;
}

// The top of the order is held as the browser holds a loaded page; a move that reaches past it would read more, which none of these do.
const HELD_ONLY = {
  fetchPage: async () => {
    throw new Error("the move read past the rows held");
  },
} as unknown as DataSource;

async function planOn(
  rows: RankRow[],
  move: RowMove,
  extra: RankRow[] = [],
): Promise<MoveWrite[]> {
  return planRowMove(
    ORDERS_SERVER_DEF,
    HELD_ONLY,
    { query: MANUAL, rows: rows.map(toGridRow), nextCursor: null },
    move,
    extra.map(toGridRow),
  );
}

async function readRefusal(run: () => Promise<unknown>) {
  await client.query("SAVEPOINT refused");
  try {
    await run();
    return null;
  } catch (error) {
    const { message, detail } = error as { message: string; detail?: string };
    return { code: message, params: JSON.parse(detail ?? "{}") as unknown };
  } finally {
    await client.query("ROLLBACK TO SAVEPOINT refused");
  }
}

async function readSourceRefusal(run: () => Promise<unknown> | undefined) {
  await client.query("SAVEPOINT refused");
  try {
    await run();
    return null;
  } catch (error) {
    if (error instanceof SourceError) {
      return { code: error.code, params: error.params };
    }
    throw error;
  } finally {
    await client.query("ROLLBACK TO SAVEPOINT refused");
  }
}

// Every list sent through the Data API is one the function refuses, since its call commits.
async function readApiRefusal(run: () => Promise<unknown> | undefined) {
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

const execute: SqlExecutor = async <T extends object>(sql: SqlQuery) =>
  (await client.query(sql.text, sql.values)).rows as T[];

beforeAll(async () => {
  await client.connect();
}, SLOW);

afterAll(async () => {
  await client.end();
}, SLOW);

describe("the orders' move function writes the list core planned", () => {
  test(
    "a planned move writes the moved order alone, at the rank core gave it",
    () =>
      asAnonymous(async () => {
        const top = await listTop();
        const at = findGap(top);
        const [first, second, , , moving] = top.slice(at);
        const writes = await planOn(top, {
          id: moving.id,
          index: 1,
          after: first.id,
          before: null,
        });
        const changed = await moveOrders(writes);
        expect(changed).toHaveLength(1);
        expect(changed[0].id).toBe(moving.id);
        expect(Number(changed[0].rank)).toBe(
          (Number(first.rank) + Number(second.rank)) / 2,
        );
        expect(Number(changed[0].rank)).toBe(Number(writes[0].rank));
      }),
    SLOW,
  );

  test(
    "a stale write is refused as move_conflict and writes nothing, whether the moved order or a checked one went stale",
    () =>
      asAnonymous(async () => {
        const top = await listTop();
        const [first, , , , moving] = top;
        const writes = await planOn(top, {
          id: moving.id,
          index: 1,
          after: first.id,
          before: null,
        });
        const staleMoved = writes.map((write, at) =>
          at === 0 ? { ...write, expected: Number(write.expected) + 1 } : write,
        );
        expect(await readRefusal(() => moveOrders(staleMoved))).toEqual({
          code: "move_conflict",
          params: {},
        });
        expect(
          await readRefusal(async () => {
            await client.query("RESET ROLE");
            await client.query(
              "UPDATE orders SET rank = rank + 1 WHERE id = $1",
              [writes[1].id],
            );
            await client.query("SET LOCAL ROLE anonymous");
            return moveOrders(writes);
          }),
        ).toEqual({ code: "move_conflict", params: {} });
        expect(await listTop()).toEqual(top);
      }),
    SLOW,
  );

  test(
    "a lane the transitions refuse is refused as transition_refused and writes neither the lane nor the place",
    () =>
      asAnonymous(async () => {
        const [moving] = await listTop("pending");
        const shipped = await listTop("shipped");
        const writes = await planOn(
          shipped,
          {
            id: moving.id,
            index: 1,
            after: shipped[0].id,
            before: null,
            lane: "shipped",
          },
          [moving],
        );
        expect(await readRefusal(() => moveOrders(writes))).toEqual({
          code: "transition_refused",
          params: { to: "shipped" },
        });
        const [still] = (await listTop("pending")).filter(
          (row) => row.id === moving.id,
        );
        expect(still).toEqual(moving);
        expect(await listTop("shipped")).toEqual(shipped);
      }),
    SLOW,
  );

  test(
    "a missing moved order is unknown_row, any other missing order move_conflict, and a list with no writes or one order twice an invalid value",
    () =>
      asAnonymous(async () => {
        const [first, second] = await listTop();
        const rank = Number(first.rank);
        expect(
          await readRefusal(() =>
            moveOrders([{ id: UNKNOWN, expected: 1, rank: 2 }]),
          ),
        ).toEqual({ code: "unknown_row", params: { id: UNKNOWN } });
        expect(
          await readRefusal(() =>
            moveOrders([
              { id: first.id, expected: rank, rank: rank - 1 },
              { id: UNKNOWN, expected: 1, rank: 1 },
            ]),
          ),
        ).toEqual({ code: "move_conflict", params: {} });
        expect(await readRefusal(() => moveOrders([]))).toEqual({
          code: "invalid_value",
          params: { field: "writes" },
        });
        expect(
          await readRefusal(() =>
            moveOrders([
              { id: second.id, expected: 1, rank: 2 },
              { id: second.id, expected: 1, rank: 2 },
            ]),
          ),
        ).toEqual({ code: "invalid_value", params: { field: "id" } });
      }),
    SLOW,
  );

  test(
    "a lane change to the lane the order is in is no step and is allowed",
    () =>
      asAnonymous(async () => {
        const [moving] = await listTop("shipped");
        const rank = Number(moving.rank);
        const changed = await moveOrders([
          { id: moving.id, expected: rank, rank, lane: "shipped" },
        ]);
        expect(changed.map((row) => row.status_code)).toEqual(["shipped"]);
      }),
    SLOW,
  );

  test(
    "a move across lanes writes the status and the place in one call",
    () =>
      asAnonymous(async () => {
        const [moving] = await listTop("pending");
        const paid = await listTop("paid");
        const [anchor, next] = paid;
        const writes = await planOn(
          paid,
          {
            id: moving.id,
            index: 1,
            after: anchor.id,
            before: next.id,
            lane: "paid",
          },
          [moving],
        );
        const changed = await moveOrders(writes);
        expect(changed.map((row) => [row.id, row.status_code])).toEqual([
          [moving.id, "paid"],
        ]);
        const lane = (await listTop("paid")).map((row) => row.id);
        expect(lane.slice(0, 3)).toEqual([anchor.id, moving.id, next.id]);
      }),
    SLOW,
  );

  test(
    "moves into one gap until it runs out spread the window core planned, and the order stays as moved",
    () =>
      asAnonymous(async () => {
        const start = await listTop();
        let order = start.map((row) => row.id);
        const anchor = start[10].id;
        let spread = 0;
        for (let step = 0; step < 70; step += 1) {
          const id = start[40 + (step % 30)].id;
          const writes = await planOn(await listTop(), {
            id,
            index: 0,
            after: anchor,
            before: null,
          });
          const changed = await moveOrders(writes);
          expect(changed.length).toBeGreaterThan(0);
          if (changed.length > 1) {
            spread += 1;
          }
          order = placeAfter(order, id, anchor);
        }
        expect(spread).toBeGreaterThan(0);
        const after = await listTop();
        expect(after.map((row) => row.id)).toEqual(order);
        // A board move plans within one lane, so the shared orders may already tie across lanes; only the ranks written here must be unique.
        const before = new Map(start.map((row) => [row.id, row.rank]));
        const ranks = after.map((row) => row.rank);
        const written = after.filter((row) => before.get(row.id) !== row.rank);
        expect(written.length).toBeGreaterThan(0);
        expect(
          written.filter(
            (row) => ranks.indexOf(row.rank) !== ranks.lastIndexOf(row.rank),
          ),
        ).toEqual([]);
      }),
    SLOW,
  );

  test(
    "the SQL source writes a planned move and refuses as the orders' function does",
    async () => {
      const source: GridFunctions = {
        getRows: (request, signal) =>
          sqlRows(execute, TABLE, ORDERS_GRID_DEF, request, signal),
        getRow: (key, signal) =>
          sqlRow(execute, TABLE, ORDERS_GRID_DEF, key, signal),
        getLanes: (request, signal) =>
          sqlLanes(
            execute,
            TABLE,
            ORDERS_GRID_DEF,
            { transitions: ORDERS_TRANSITIONS },
            request,
            signal,
          ),
        getOptions: (field, search, signal) =>
          sqlOptions(
            execute,
            TABLE,
            ORDERS_GRID_DEF,
            {},
            field,
            search,
            signal,
          ),
        saveEdits: (edits) =>
          sqlSaveEdits(execute, TABLE, ORDERS_GRID_DEF, edits, {
            fields: [],
            transitions: ORDERS_TRANSITIONS,
          }),
        moveRow: (intent) =>
          sqlMoveRow(execute, TABLE, ORDERS_GRID_DEF, intent, {
            transitions: ORDERS_TRANSITIONS,
          }),
      };
      const reader = createGridSource(ORDERS_SERVER_DEF, source);
      const [moving] = await listTop("pending");
      const shipped = await listTop("shipped");
      const top = await listTop();
      const rank = Number(moving.rank);
      const lists: MoveWrite[][] = [
        Array.from({ length: MOVE_WRITES_MAX + 1 }, () => ({
          id: moving.id,
          expected: rank,
          rank,
        })),
        [{ id: moving.id, expected: rank, rank: 0.1 + 0.2 }],
        [{ id: moving.id, expected: rank, rank: null, lane: "paid" }],
        [{ id: moving.id, expected: rank, rank, lane: null }] as never,
        [
          { id: "x", expected: 1, rank: 2 },
          { id: "y", expected: 1, rank: 2 },
        ],
        [
          { id: moving.id, expected: rank, rank },
          { id: "y", expected: 1, rank: 2 },
        ],
        [
          { id: moving.id.toUpperCase(), expected: rank, rank },
          { id: moving.id, expected: rank, rank },
        ],
        [{ id: UNKNOWN, expected: 1, rank: 2 }],
        [{ id: moving.id, expected: rank + 1, rank: rank - 1 }],
        [
          { id: moving.id, expected: rank, rank: rank + 0.5 },
          { id: shipped[0].id, expected: Number(shipped[0].rank), rank: 9e9 },
        ],
        await planOn(
          shipped,
          {
            id: moving.id,
            index: 1,
            after: shipped[0].id,
            before: null,
            lane: "shipped",
          },
          [moving],
        ),
        [{ id: moving.id, expected: rank, rank, lane: "shipped" }],
      ];
      const bySource: unknown[] = [];
      const byFunction: unknown[] = [];
      await client.query("BEGIN");
      try {
        for (const writes of lists.slice(0, -1)) {
          bySource.push(
            await readSourceRefusal(() =>
              source.moveRow?.({
                key: writes[0]?.id ?? "",
                after: null,
                before: null,
                writes,
              }),
            ),
          );
        }
        bySource.push(
          await readSourceRefusal(() =>
            source.moveRow?.({
              key: moving.id,
              lane: "shipped",
              after: null,
              before: null,
              writes: lists[lists.length - 1],
            }),
          ),
        );
        const writes = await planRowMove(
          ORDERS_SERVER_DEF,
          reader,
          { query: MANUAL, rows: top.map(toGridRow), nextCursor: null },
          {
            id: top[findGap(top) + 4].id,
            index: 1,
            after: top[findGap(top)].id,
            before: null,
          },
        );
        const written = await reader.moveRow({
          key: top[findGap(top) + 4].id,
          after: top[findGap(top)].id,
          before: null,
          writes,
        });
        expect(written.map((row) => [row.id, row.rank])).toEqual([
          [top[findGap(top) + 4].id, writes[0].rank],
        ]);
      } finally {
        await client.query("ROLLBACK");
      }
      await asAnonymous(async () => {
        for (const writes of lists) {
          byFunction.push(await readRefusal(() => moveOrders(writes)));
        }
      });
      const { token } = await signAnonymousToken();
      const dataApi = createDataApiClient(token);
      const byApi: unknown[] = [];
      for (const writes of lists) {
        byApi.push(
          await readApiRefusal(() =>
            dataApiMoveRow(dataApi, "move_orders", ORDERS_GRID_DEF, {
              key: writes[0]?.id ?? "",
              after: null,
              before: null,
              writes,
            }),
          ),
        );
      }
      expect(byApi).toEqual(bySource);
      expect(bySource).toEqual([
        { code: "invalid_value", params: { field: "writes" } },
        { code: "invalid_value", params: { field: "writes" } },
        { code: "invalid_value", params: { field: "writes" } },
        { code: "invalid_value", params: { field: "writes" } },
        { code: "unknown_row", params: { id: "x" } },
        { code: "move_conflict", params: {} },
        { code: "invalid_value", params: { field: "id" } },
        { code: "unknown_row", params: { id: UNKNOWN } },
        { code: "move_conflict", params: {} },
        { code: "invalid_value", params: { field: "writes" } },
        { code: "transition_refused", params: { to: "shipped" } },
        { code: "transition_refused", params: { to: "shipped" } },
      ]);
      expect(byFunction).toEqual(bySource);
    },
    SLOW,
  );

  test(
    "the anonymous role reads the grid and calls the move function, and writes nothing itself",
    () =>
      asAnonymous(async () => {
        const [first] = await listTop();
        const refused = await readRefusal(() =>
          client.query("UPDATE orders SET note = 'x' WHERE id = $1", [
            first.id,
          ]),
        );
        expect(refused?.code).toContain("permission denied");
        const old = await readRefusal(() =>
          client.query("SELECT * FROM move_order_rank($1)", [first.id]),
        );
        expect(old?.code).toContain("does not exist");
      }),
    SLOW,
  );
});
