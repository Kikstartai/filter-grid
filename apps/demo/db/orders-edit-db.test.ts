import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Client } from "pg";

import { SourceError, type CellEdit } from "@kikstart/filter-grid";
import {
  sqlSaveEdits,
  type SqlExecutor,
  type SqlQuery,
} from "../src/lib/grid-sql";

import { ORDERS_EDITABLE_FIELDS } from "../src/core/orders/orders-grid-def";
import { ORDERS_SERVER_DEF } from "../src/core/orders/orders-server-def";
import { ORDERS_TRANSITIONS } from "../src/core/orders/orders-tables";

const SLOW = 60_000;
const UNKNOWN = "00000000-0000-7000-8000-000000000000";

interface OrderRow {
  id: string;
  status_code: string;
  priority: string;
  item_count: number;
  note: string | null;
}

const client = new Client({
  connectionString: process.env.FILTER_GRID_DATABASE_URL,
});

async function listFirst(): Promise<OrderRow[]> {
  const { rows } = await client.query<OrderRow>(
    "SELECT id, status_code, priority, item_count, note FROM orders WHERE status_code = 'pending' ORDER BY id LIMIT 2",
  );
  return rows;
}

async function readAnswer(run: () => Promise<unknown>): Promise<unknown> {
  await client.query("SAVEPOINT edited");
  try {
    return await run();
  } catch (error) {
    if (error instanceof SourceError) {
      return { code: error.code, params: error.params };
    }
    const { message, detail } = error as { message: string; detail?: string };
    return { code: message, params: JSON.parse(detail ?? "{}") as unknown };
  } finally {
    await client.query("ROLLBACK TO SAVEPOINT edited");
  }
}

const execute: SqlExecutor = async <T extends object>(sql: SqlQuery) =>
  (await client.query(sql.text, sql.values)).rows as T[];

async function callFunction(edits: unknown): Promise<unknown> {
  const { rows } = await client.query<{ answer: unknown }>(
    `SELECT ${"edit_orders"}($1::jsonb) AS answer`,
    [JSON.stringify(edits)],
  );
  return rows[0].answer;
}

function withoutRows(answer: unknown): unknown {
  const saved = answer as { saved?: boolean; rows?: { id: string }[] };
  return saved.saved === true
    ? { saved: true, ids: (saved.rows ?? []).map((row) => row.id) }
    : answer;
}

beforeAll(async () => {
  await client.connect();
}, SLOW);

afterAll(async () => {
  await client.end();
}, SLOW);

// Every save runs inside a transaction that is rolled back, so the shared orders are never written.
describe("the orders' edit function", () => {
  test(
    "it answers every save as the SQL source does, and only its owner may call it",
    async () => {
      const [first, second] = await listFirst();
      const saves: unknown[] = [
        { not: "a list" },
        [{ id: "x", field: "note", value: "a", expected: first.note }],
        [
          {
            id: first.id,
            field: "status_code",
            value: "shipped",
            expected: "pending",
          },
          {
            id: first.id,
            field: "customer_id",
            value: UNKNOWN,
            expected: UNKNOWN,
          },
          { id: second.id, field: "item_count", value: 1.5, expected: 1 },
          { id: UNKNOWN, field: "note", value: "a", expected: null },
          { id: second.id, field: "priority", value: "low", expected: "nope" },
        ],
        [
          {
            id: first.id,
            field: "note",
            value: "edited",
            expected: first.note,
          },
          {
            id: second.id,
            field: "item_count",
            value: second.item_count + 1,
            expected: second.item_count,
          },
        ],
      ];
      const bySource: unknown[] = [];
      const byFunction: unknown[] = [];
      await client.query("BEGIN");
      try {
        for (const edits of saves) {
          bySource.push(
            withoutRows(
              await readAnswer(async () =>
                sqlSaveEdits(
                  execute,
                  ORDERS_SERVER_DEF.table,
                  ORDERS_SERVER_DEF,
                  edits as CellEdit[],
                  {
                    fields: ORDERS_EDITABLE_FIELDS,
                    transitions: ORDERS_TRANSITIONS,
                  },
                ),
              ),
            ),
          );
          byFunction.push(
            withoutRows(await readAnswer(() => callFunction(edits))),
          );
        }
        const refused = await readAnswer(async () => {
          await client.query("SET LOCAL ROLE anonymous");
          return callFunction([]);
        });
        expect(refused).toMatchObject({
          code: `permission denied for function ${"edit_orders"}`,
        });
      } finally {
        await client.query("ROLLBACK");
      }
      expect(byFunction).toEqual(bySource);
      expect(bySource.slice(0, 2)).toEqual([
        { code: "invalid_value", params: { field: "edits" } },
        { code: "invalid_value", params: { field: "id" } },
      ]);
      expect(
        (bySource[2] as { failures: { code: string }[] }).failures.map(
          (failure) => failure.code,
        ),
      ).toEqual([
        "transition_refused",
        "not_editable",
        "wrong_type",
        "unknown_row",
        "conflict",
      ]);
      expect(bySource[3]).toEqual({ saved: true, ids: [first.id, second.id] });
    },
    SLOW,
  );
});
