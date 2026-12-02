import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Client, type Pool } from "pg";

import {
  decodeQuery,
  type GridRow,
  type QueryState,
} from "@kikstart/filter-grid";

import { buildRankMoveSql } from "../src/core/orders/orders-moves";
import { type ReorderBody } from "../src/lib/grid-protocol";
import { buildRowSql, QueryRejected } from "../src/server/grid/sql-builder";
import {
  createGridHandler,
  type GridMoves,
} from "../src/server/grid/grid-handler";
import {
  listGridPage,
  type SqlExecutor,
} from "../src/server/grid/query-runner";
import { type ServerGridDef } from "../src/server/grid/server-def";
import { createPgExecutor } from "../src/server/grid/pg";
import { createDemoPool } from "../src/lib/pg-executor";

const TABLE = `qg_moves_${process.pid}`;
const ROW_COUNT = 120;
const SLOW = 60_000;

const DEF: ServerGridDef = {
  id: "moves",
  table: TABLE,
  defaultSort: [{ field: "name", direction: "asc" }],
  laneField: "team",
  reorderField: "rank",
  fields: [
    { key: "id", label: "ID", type: "id", hidden: true },
    { key: "name", label: "Name", type: "text" },
    {
      key: "team",
      label: "Team",
      type: "enum",
      options: [
        { value: "even", label: "Even" },
        { value: "odd", label: "Odd" },
      ],
    },
  ],
  indexes: [{ filter: [], sort: ["name"] }],
};

const MANUAL = decodeQuery(DEF, new URLSearchParams("sort=rank.asc"));

function laneQuery(team: string): QueryState {
  return {
    ...MANUAL,
    filters: [{ field: "team", op: "any_of", values: [team] }],
  };
}

function idOf(index: number): string {
  return `00000000-0000-7000-8000-${String(index + 1).padStart(12, "0")}`;
}

const client = new Client({
  connectionString: process.env.FILTER_GRID_DATABASE_URL,
});
let pool: Pool;
let execute: SqlExecutor;

async function reorder(move: ReorderBody): Promise<GridRow[]> {
  const changed = await execute<{ id: string }>(buildRankMoveSql(TABLE, move));
  return Promise.all(
    changed.map(async ({ id }) => {
      const [row] = await execute<GridRow>(buildRowSql(DEF, id));
      return row;
    }),
  );
}

async function walk(query: QueryState, limit: number): Promise<GridRow[]> {
  const rows: GridRow[] = [];
  let cursor: string | null = null;
  for (;;) {
    const page = await listGridPage(DEF, execute, { ...query, cursor }, limit);
    rows.push(...page.rows);
    if (!(page.nextCursor !== null)) {
      return rows;
    }
    cursor = page.nextCursor;
  }
}

async function readLane(team: string): Promise<string[]> {
  return (await walk(laneQuery(team), 500)).map((row) => String(row.id));
}

function postOrder(body: ReorderBody, change: GridMoves["change"]) {
  const handler = createGridHandler({
    def: DEF,
    execute,
    basePath: "/moves",
    moves: { transitions: async () => [], change, reorder },
    onError: () => undefined,
  });
  return handler(
    new Request("http://grid.test/moves/order", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

function placeAfter(order: string[], id: string, anchor: string): string[] {
  const rest = order.filter((item) => item !== id);
  const at = rest.indexOf(anchor) + 1;
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

beforeAll(async () => {
  await client.connect();
  pool = createDemoPool(process.env.FILTER_GRID_DATABASE_URL);
  execute = createPgExecutor(pool, { statementTimeoutMs: 5000 });
  await client.query(`DROP TABLE IF EXISTS ${TABLE}`);
  await client.query(
    `CREATE TABLE ${TABLE} (id uuid PRIMARY KEY, name text NOT NULL, team text NOT NULL, rank numeric NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`,
  );
  await client.query(
    `INSERT INTO ${TABLE} (id, name, team, rank) SELECT ($1::text || lpad(n::text, 12, '0'))::uuid, 'Row ' || n, CASE WHEN n % 2 = 0 THEN 'even' ELSE 'odd' END, n FROM generate_series(1, ${ROW_COUNT}) n`,
    ["00000000-0000-7000-8000-"],
  );
  await client.query(
    `CREATE INDEX ${TABLE}_rank ON ${TABLE} (rank, id); CREATE INDEX ${TABLE}_team_rank ON ${TABLE} (team, rank, id)`,
  );
}, SLOW);

afterAll(async () => {
  await client.query(`DROP TABLE IF EXISTS ${TABLE}`);
  await client.end();
  await pool.end();
}, SLOW);

describe("the application's move callbacks on a real table, through the pg executor", () => {
  test(
    "a move writes one row, halfway between its new neighbours in the whole table",
    async () => {
      const changed = await reorder({
        id: idOf(9),
        after: idOf(2),
        before: idOf(3),
      });
      expect(changed).toEqual([
        expect.objectContaining({ id: idOf(9), rank: 3.5 }),
      ]);
      const top = await reorder({ id: idOf(5), after: null, before: idOf(0) });
      expect(top).toEqual([expect.objectContaining({ id: idOf(5), rank: 0 })]);
      const bottom = await reorder({
        id: idOf(0),
        after: idOf(ROW_COUNT - 1),
        before: null,
      });
      expect(bottom).toEqual([
        expect.objectContaining({ id: idOf(0), rank: ROW_COUNT + 1 }),
      ]);
    },
    SLOW,
  );

  test(
    "an unknown row or neighbour writes nothing",
    async () => {
      expect(
        await reorder({ id: idOf(500), after: idOf(1), before: null }),
      ).toEqual([]);
      expect(
        await reorder({ id: idOf(1), after: idOf(500), before: null }),
      ).toEqual([]);
    },
    SLOW,
  );

  test(
    "moves into one gap until it runs out spread the packed rows, and a keyset walk still reads every row once in order",
    async () => {
      let order = (await walk(MANUAL, 500)).map((row) => String(row.id));
      const anchor = idOf(40);
      let spread = 0;
      for (let step = 0; step < 70; step += 1) {
        const id = idOf(60 + (step % 30));
        const changed = await execute<{ id: string }>(
          buildRankMoveSql(TABLE, { id, after: anchor, before: null }),
        );
        expect(changed.length).toBeGreaterThan(0);
        if (changed.length > 1) {
          spread += 1;
        }
        order = placeAfter(order, id, anchor);
      }
      expect(spread).toBeGreaterThan(0);
      const rows = await walk(MANUAL, 7);
      expect(rows.map((row) => String(row.id))).toEqual(order);
      const values = rows.map((row) => Number(row.rank));
      expect(new Set(values).size).toBe(values.length);
    },
    SLOW,
  );

  test(
    "a move within a lane lands between its neighbours there",
    async () => {
      const [first, second, third] = await readLane("odd");
      const response = await postOrder(
        { id: third, after: first, before: second },
        async () => {
          throw new Error("no lane change");
        },
      );
      expect(response.status).toBe(200);
      expect((await readLane("odd")).slice(0, 3)).toEqual([
        first,
        third,
        second,
      ]);
    },
    SLOW,
  );

  test(
    "a move across lanes runs the change callback, then the reorder callback writes the place",
    async () => {
      const moving = idOf(0);
      const [anchor, next] = await readLane("even");
      const changes: string[] = [];
      const response = await postOrder(
        { id: moving, after: anchor, before: next, lane: "even" },
        async (id, to) => {
          changes.push(id);
          const [row] = await execute<GridRow>({
            text: `UPDATE ${TABLE} SET team = $2 WHERE id = $1::uuid RETURNING id`,
            values: [id, to],
          });
          return row;
        },
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual([
        expect.objectContaining({ id: moving, team: "even" }),
      ]);
      expect(changes).toEqual([moving]);
      expect((await readLane("even")).slice(0, 3)).toEqual([
        anchor,
        moving,
        next,
      ]);
      expect(await readLane("odd")).not.toContain(moving);
    },
    SLOW,
  );

  test(
    "a lane the change callback refuses writes neither the lane nor the place",
    async () => {
      const moving = idOf(2);
      const before = await readLane("odd");
      const [anchor] = await readLane("even");
      const response = await postOrder(
        { id: moving, after: anchor, before: null, lane: "even" },
        async (_id, to) => {
          throw new QueryRejected("transition_refused", "transition_refused", {
            to,
          });
        },
      );
      expect(response.status).toBe(409);
      expect(await readLane("odd")).toEqual(before);
    },
    SLOW,
  );
});
