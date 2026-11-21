import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Client } from "pg";

import { decodeQuery, type GridRow } from "@kikstart/query-grid";
import {
  buildMoveSql,
  listGridMigrationSteps,
  listGridPage,
  type PostgresGridDef,
  type SqlExecutor,
} from "@kikstart/query-grid-postgres";

import { createPgExecutor, type PgExecutor } from "../src/lib/pg-executor";

const TABLE = `qg_reorder_${process.pid}`;
const ROW_COUNT = 120;
const SLOW = 60_000;

const DEF: PostgresGridDef = {
  id: "reorder",
  table: TABLE,
  defaultSort: [{ field: "name", direction: "asc" }],
  reorderField: "place",
  fields: [
    { key: "id", label: "ID", type: "id", hidden: true },
    { key: "name", label: "Name", type: "text" },
    { key: "team", label: "Team", type: "text" },
  ],
  indexes: [{ filter: [], sort: ["name"] }],
};

const MANUAL = decodeQuery(DEF, new URLSearchParams("sort=place.asc"));

function idOf(index: number): string {
  return `00000000-0000-7000-8000-${String(index + 1).padStart(12, "0")}`;
}

const client = new Client({
  connectionString: process.env.QUERY_GRID_DATABASE_URL,
});
let executor: PgExecutor;
const execute: SqlExecutor = (sql, settings, abort) =>
  executor.execute(sql, settings, abort);

async function walk(limit: number): Promise<GridRow[]> {
  const rows: GridRow[] = [];
  let cursor: string | null = null;
  for (;;) {
    const page = await listGridPage(DEF, execute, { ...MANUAL, cursor }, limit);
    rows.push(...page.rows);
    if (!page.hasNext) {
      return rows;
    }
    cursor = page.nextCursor;
  }
}

async function move(
  id: string,
  after: string | null,
  before: string | null,
): Promise<GridRow[]> {
  return execute<GridRow>(buildMoveSql(DEF, { id, after, before }));
}

function placeAfter(order: string[], id: string, anchor: string): string[] {
  const rest = order.filter((item) => item !== id);
  const at = rest.indexOf(anchor) + 1;
  return [...rest.slice(0, at), id, ...rest.slice(at)];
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

describe("the reorder column on a real table", () => {
  test(
    "the migration adds it, numbers every row in key order and indexes it; a re-run changes nothing",
    async () => {
      const rows = await walk(50);
      expect(rows.map((row) => row.id)).toEqual(
        Array.from({ length: ROW_COUNT }, (_, at) => idOf(at)),
      );
      expect(rows.map((row) => row.place)).toEqual(
        Array.from({ length: ROW_COUNT }, (_, at) => at + 1),
      );
      for (const step of listGridMigrationSteps(DEF)) {
        await client.query(step.sql);
      }
      const index = await client.query(
        `SELECT indexdef FROM pg_indexes WHERE tablename = $1 AND indexname LIKE '%place%'`,
        [TABLE],
      );
      expect(index.rows.map((row) => row.indexdef)).toEqual([
        expect.stringContaining("(place, id)"),
      ]);
    },
    SLOW,
  );

  test(
    "a column of another type is refused by name",
    async () => {
      const other = `${TABLE}_int`;
      const own = new Client({
        connectionString: process.env.QUERY_GRID_DATABASE_URL,
      });
      await own.connect();
      try {
        await own.query(`DROP TABLE IF EXISTS ${other}`);
        await own.query(
          `CREATE TABLE ${other} (id uuid PRIMARY KEY, place integer)`,
        );
        const check = listGridMigrationSteps({ ...DEF, table: other }).find(
          (step) => step.sql.startsWith("DO $reorder$"),
        );
        const refusal = await own.query(check?.sql ?? "").then(
          () => "",
          (error: Error) => error.message,
        );
        expect(refusal).toContain(`${other}.place is integer, not numeric`);
      } finally {
        await own.query(`DROP TABLE IF EXISTS ${other}`);
        await own.end();
      }
    },
    SLOW,
  );

  test(
    "a move writes one row, halfway between its new neighbours in the whole table",
    async () => {
      const changed = await move(idOf(9), idOf(2), idOf(3));
      expect(changed).toHaveLength(1);
      expect(changed[0]).toMatchObject({ id: idOf(9), place: 3.5 });
      const top = await move(idOf(5), null, idOf(0));
      expect(top).toEqual([expect.objectContaining({ id: idOf(5), place: 0 })]);
      const bottom = await move(idOf(0), idOf(ROW_COUNT - 1), null);
      expect(bottom).toEqual([
        expect.objectContaining({ id: idOf(0), place: ROW_COUNT + 1 }),
      ]);
    },
    SLOW,
  );

  test(
    "an unknown row or neighbour writes nothing",
    async () => {
      expect(await move(idOf(500), idOf(1), null)).toEqual([]);
      expect(await move(idOf(1), idOf(500), null)).toEqual([]);
    },
    SLOW,
  );

  test(
    "moves into one gap until it runs out spread the packed rows, and a keyset walk still reads every row once in order",
    async () => {
      let order = (await walk(500)).map((row) => String(row.id));
      const anchor = idOf(40);
      let spread = 0;
      for (let step = 0; step < 70; step += 1) {
        const id = idOf(60 + (step % 30));
        const changed = await move(id, anchor, null);
        expect(changed.length).toBeGreaterThan(0);
        if (changed.length > 1) {
          spread += 1;
        }
        order = placeAfter(order, id, anchor);
      }
      expect(spread).toBeGreaterThan(0);
      const rows = await walk(7);
      expect(rows.map((row) => String(row.id))).toEqual(order);
      const values = rows.map((row) => Number(row.place));
      expect(new Set(values).size).toBe(values.length);
      expect(
        values.every(
          (value) =>
            String(value).replace(/[-.]/g, "").replace(/^0+/, "").length <= 15,
        ),
      ).toBe(true);
    },
    SLOW,
  );
});
