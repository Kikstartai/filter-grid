import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Client } from "pg";

import {
  decodeQuery,
  type GridRow,
  type QueryState,
} from "@kikstart/query-grid";
import {
  buildMoveSql,
  buildPageSql,
  createGridHandler,
  type GridMoves,
  listGridMigrationSteps,
  listGridPage,
  type PostgresGridDef,
  QueryRejected,
  type SqlExecutor,
} from "@kikstart/query-grid-postgres";

import { createPgExecutor, type PgExecutor } from "../src/lib/pg-executor";

const TABLE = `qg_lane_order_${process.pid}`;
const ROW_COUNT = 40;
const SLOW = 60_000;

const DEF: PostgresGridDef = {
  id: "lane-order",
  table: TABLE,
  defaultSort: [{ field: "name", direction: "asc" }],
  laneField: "team",
  reorderField: "place",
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

const MANUAL = decodeQuery(DEF, new URLSearchParams("sort=place.asc"));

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
  connectionString: process.env.QUERY_GRID_DATABASE_URL,
});
let executor: PgExecutor;
const execute: SqlExecutor = (sql, settings, abort) =>
  executor.execute(sql, settings, abort);

function postOrder(
  body: { id: string; after: string; before: string | null; lane: string },
  change: GridMoves["change"],
): Promise<Response> {
  const handler = createGridHandler({
    def: DEF,
    execute,
    basePath: "/order-test",
    moves: { transitions: async () => [], change },
    onError: () => undefined,
  });
  return handler(
    new Request("http://grid.test/order-test/order", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

async function readLane(team: string): Promise<string[]> {
  const page = await listGridPage(DEF, execute, laneQuery(team), 500);
  return page.rows.map((row) => String(row.id));
}

beforeAll(async () => {
  await client.connect();
  executor = createPgExecutor(process.env.QUERY_GRID_DATABASE_URL ?? "");
  await client.query(`DROP TABLE IF EXISTS ${TABLE}`);
  await client.query(
    `CREATE TABLE ${TABLE} (id uuid PRIMARY KEY, name text NOT NULL, team text NOT NULL)`,
  );
  await client.query(
    `INSERT INTO ${TABLE} (id, name, team) SELECT ($1::text || lpad(n::text, 12, '0'))::uuid, 'Row ' || n, CASE WHEN n % 2 = 0 THEN 'even' ELSE 'odd' END FROM generate_series(1, ${ROW_COUNT}) n`,
    ["00000000-0000-7000-8000-"],
  );
  for (const step of listGridMigrationSteps(DEF)) {
    await client.query(step.sql);
  }
}, SLOW);

afterAll(async () => {
  await client.query(`DROP TABLE IF EXISTS ${TABLE}`);
  await client.end();
  await executor.end();
}, SLOW);

describe("manual order within a lane on a real table", () => {
  test(
    "the migration creates the lane's order index and a lane is read from it",
    async () => {
      const index = await client.query(
        `SELECT indexdef FROM pg_indexes WHERE tablename = $1 AND indexdef LIKE '%(team, place, id)%'`,
        [TABLE],
      );
      expect(index.rows).toHaveLength(1);
      const sql = buildPageSql(DEF, laneQuery("odd"), 20);
      await client.query("BEGIN; SET LOCAL enable_seqscan = off");
      const { rows } = await client.query<{ "QUERY PLAN": string }>(
        `EXPLAIN ${sql.text}`,
        sql.values,
      );
      await client.query("ROLLBACK");
      const plan = rows.map((row) => row["QUERY PLAN"]).join("\n");
      expect(plan).toContain("team__place");
      expect(plan).not.toContain("Sort");
    },
    SLOW,
  );

  test(
    "a move within a lane lands between its neighbours there",
    async () => {
      const odd = await readLane("odd");
      const [first, second, third] = odd;
      const changed = await execute<GridRow>(
        buildMoveSql(DEF, { id: third, after: first, before: second }),
      );
      expect(changed).toHaveLength(1);
      expect((await readLane("odd")).slice(0, 3)).toEqual([
        first,
        third,
        second,
      ]);
    },
    SLOW,
  );

  test(
    "a move across lanes runs the lane hook, then writes the place",
    async () => {
      const moving = idOf(0);
      const [anchor, next] = await readLane("even");
      const changes: string[] = [];
      const response = await postOrder(
        { id: moving, after: anchor, before: next, lane: "even" },
        async (id, to) => {
          changes.push(id);
          const { rows } = await client.query<GridRow>(
            `UPDATE ${TABLE} SET team = $2 WHERE id = $1 RETURNING *`,
            [id, to],
          );
          return rows[0];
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
    "a lane the hook refuses writes neither the lane nor the place",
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
