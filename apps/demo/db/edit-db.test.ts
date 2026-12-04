import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Client } from "pg";

import {
  sameCellValue,
  type CellEdit,
  type GridRow,
  type GridValue,
  type SaveEditsResult,
} from "@kikstart/filter-grid";
import { createGridHandler } from "../src/server/grid/grid-handler";
import { type SqlGridDef } from "@kikstart/filter-grid-sql";
import { type SqlQuery } from "@kikstart/filter-grid-sql";
import { offerAll } from "./offer-all";

const TABLE = "filter_grid_edit_probe";
const A = "018f4b5e-0000-7000-8000-00000000000a";
const B = "018f4b5e-0000-7000-8000-00000000000b";
const GHOST = "018f4b5e-0000-7000-8000-0000000000ff";

const PROBE: SqlGridDef = offerAll({
  id: "edit-probe",
  relation: TABLE,
  defaultSort: [{ field: "seen_at", direction: "desc" }],
  fields: [
    { key: "id", label: "ID", type: "id" },
    { key: "title", label: "Title", type: "text" },
    { key: "note", label: "Note", type: "text", nullable: true },
    { key: "amount", label: "Amount", type: "money" },
    { key: "ratio", label: "Ratio", type: "decimal", nullable: true },
    { key: "done", label: "Done", type: "boolean" },
    { key: "tags", label: "Tags", type: "array" },
    { key: "due", label: "Due", type: "date", nullable: true },
    { key: "seen_at", label: "Seen", type: "datetime" },
  ],
  indexes: [{ filter: [], sort: ["seen_at"] }],
});

const client = new Client({
  connectionString: process.env.FILTER_GRID_DATABASE_URL,
});

function edit(id: string, field: string, value: unknown, expected: unknown) {
  return { id, field, value, expected } as CellEdit;
}

const sent: SqlQuery[] = [];

const handler = createGridHandler({
  def: PROBE,
  execute: async <T extends object>(sql: SqlQuery) => {
    sent.push(sql);
    const { rows } = await client.query(sql.text, sql.values);
    return rows as T[];
  },
  edit: { fields: PROBE.fields.map((field) => field.key) },
});

async function save(edits: CellEdit[]) {
  const response = await handler(
    new Request("http://grid.test/edit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ edits }),
    }),
  );
  const result = (await response.json()) as SaveEditsResult;
  return {
    rows: result.saved ? result.rows : ([] as GridRow[]),
    failures: result.saved ? [] : result.failures,
  };
}

async function read(id: string) {
  const { rows } = await client.query(
    `SELECT title, note, amount::float8 AS amount, ratio::float8 AS ratio, done, tags,
       to_char(due, 'YYYY-MM-DD') AS due FROM ${TABLE} WHERE id = $1`,
    [id],
  );
  return rows[0];
}

// Everything here runs inside one transaction that is rolled back, the table included, so the shared database is never written.
describe("the edit statement on Postgres", () => {
  beforeAll(async () => {
    await client.connect();
    await client.query("BEGIN");
    await client.query(`CREATE TABLE ${TABLE} (
      id uuid PRIMARY KEY,
      title text NOT NULL,
      note text,
      amount bigint NOT NULL,
      ratio numeric,
      done boolean NOT NULL,
      tags text[] NOT NULL,
      due date,
      seen_at timestamptz NOT NULL
    )`);
    await client.query(
      `INSERT INTO ${TABLE} VALUES
        ($1, 'Alpha', NULL, 1000, 0.5, false, '{a,b}', '2026-03-04', '2026-03-04T10:30:20Z'),
        ($2, 'Beta', 'kept', 2000, NULL, true, '{}', NULL, '2026-03-05T08:00:00Z')`,
      [A, B],
    );
  });

  afterAll(async () => {
    await client.query("ROLLBACK");
    await client.end();
  });

  test("every type is written when each expected value still holds", async () => {
    const { rows, failures } = await save([
      edit(A, "title", "Hello", "Alpha"),
      edit(A, "note", "A note", ""),
      edit(A, "amount", 1250, 1000),
      edit(A, "ratio", 0.75, 0.5),
      edit(A, "done", true, false),
      edit(A, "tags", ["x"], ["a", "b"]),
      edit(A, "due", null, "2026-03-04"),
      edit(
        A,
        "seen_at",
        "2026-03-06T09:15:00.000Z",
        "2026-03-04T10:30:00.000Z",
      ),
      edit(B, "title", "World", "Beta"),
    ]);
    expect(failures).toEqual([]);
    const byId = new Map(rows.map((row) => [row.id, row]));
    expect([...byId.keys()].sort()).toEqual([A, B]);
    expect(byId.get(A)).toMatchObject({
      title: "Hello",
      note: "A note",
      amount: 1250,
      ratio: 0.75,
      done: true,
      tags: ["x"],
      due: null,
      seen_at: "2026-03-06T09:15:00.000000Z",
    });
    expect(await read(A)).toEqual({
      title: "Hello",
      note: "A note",
      amount: 1250,
      ratio: 0.75,
      done: true,
      tags: ["x"],
      due: null,
    });
    expect((await read(B)).title).toBe("World");
    expect((await read(B)).note).toBe("kept");
  });

  test("one conflict or one missing row writes nothing and names each failed cell", async () => {
    const before = [await read(A), await read(B)];
    const { rows, failures } = await save([
      edit(A, "title", "Mine", "Alpha"),
      edit(A, "amount", 1, 1250),
      edit(B, "title", "Fine", "World"),
      edit(GHOST, "title", "Ghost", "x"),
    ]);
    expect(rows).toEqual([]);
    expect(failures).toEqual([
      {
        id: A,
        field: "title",
        code: "conflict",
        params: { field: "title" },
        current: "Hello",
      },
      {
        id: GHOST,
        field: "title",
        code: "unknown_row",
        params: { field: "title" },
      },
    ]);
    expect([await read(A), await read(B)]).toEqual(before);
  });

  test("keeping mine against the current value then saves", async () => {
    const { failures } = await save([edit(A, "title", "Mine", "Hello")]);
    expect(failures).toEqual([]);
    expect((await read(A)).title).toBe("Mine");
  });

  test("a decimal stored with more precision than float8 still matches the value read", async () => {
    await client.query(
      `UPDATE ${TABLE} SET ratio = 0.12345678901234567890123 WHERE id = $1`,
      [B],
    );
    const { ratio } = (await read(B)) as { ratio: number };
    const { failures } = await save([edit(B, "ratio", 0.25, ratio)]);
    expect(failures).toEqual([]);
    expect((await read(B)).ratio).toBe(0.25);
  });

  test("the statement and sameCellValue agree on which expected values still match", async () => {
    const held = { note: null, title: "", tags: [], ratio: 0.5 };
    await client.query(
      `UPDATE ${TABLE} SET note = NULL, title = '', tags = '{}', ratio = 0.5, seen_at = '2026-03-04T10:30:20Z' WHERE id = $1`,
      [A],
    );
    const cases: [keyof typeof held | "seen_at", unknown, unknown][] = [
      ["note", "x", ""],
      ["note", "x", null],
      ["title", "x", null],
      ["title", "x", ""],
      ["tags", ["x"], null],
      ["tags", ["x"], []],
      ["ratio", 0.25, 0.5],
      ["ratio", 0.25, null],
      ["seen_at", "2026-03-06T09:15:00.000Z", "2026-03-04T10:30:00.000Z"],
      ["seen_at", "2026-03-06T09:15:00.000Z", "2026-03-04T10:31:00.000Z"],
    ];
    const values = { ...held, seen_at: "2026-03-04T10:30:20.000Z" };
    for (const [key, value, expected] of cases) {
      const field = PROBE.fields.find((item) => item.key === key)!;
      await client.query("SAVEPOINT agree");
      const { failures } = await save([edit(A, key, value, expected)]);
      await client.query("ROLLBACK TO SAVEPOINT agree");
      expect([key, expected, failures.length === 0]).toEqual([
        key,
        expected,
        sameCellValue(field, values[key] as GridValue, expected as GridValue),
      ]);
    }
  }, 30_000);

  test("the rows are locked in key order before they are compared", async () => {
    await save([edit(B, "title", "x", "World"), edit(A, "title", "y", "Mine")]);
    const sql = sent[sent.length - 1];
    const { rows } = await client.query<{ "QUERY PLAN": string }>(
      `EXPLAIN ${sql.text}`,
      sql.values,
    );
    const plan = rows.map((row) => row["QUERY PLAN"]).join("\n");
    expect(plan).toContain("LockRows");
    expect(plan).toMatch(/Sort Key: t\.id|Index Scan using .*_pkey/);
    const { rows: locks } = await client.query<{ mode: string }>(
      `SELECT mode FROM pg_locks WHERE pid = pg_backend_pid() AND relation = '${TABLE}'::regclass`,
    );
    expect(locks.map((lock) => lock.mode)).toContain("RowShareLock");
  });
});
