import {
  CONFORMANCE_GROUP_ROWS,
  CONFORMANCE_ROWS,
  CONFORMANCE_TRANSITIONS,
} from "../src/lib/grid-conformance";
export interface SqlQuery {
  text: string;
  values: unknown[];
}

export const CONFORMANCE_COLUMNS = [
  "id bigint PRIMARY KEY",
  "name text COLLATE pg_c_utf8 NOT NULL",
  "note text COLLATE pg_c_utf8",
  "status text COLLATE pg_c_utf8 NOT NULL",
  "tag text COLLATE pg_c_utf8",
  "qty bigint",
  "amount bigint NOT NULL",
  "day date",
  "at timestamptz NOT NULL",
  "labels text[]",
  "ref uuid",
  "weight numeric",
  "rank numeric",
];

const NAMES = CONFORMANCE_COLUMNS.map((column) => column.split(" ")[0]);

export function listConformanceInserts(table: string): SqlQuery[] {
  const text = `INSERT INTO ${table} (${NAMES.join(", ")}) VALUES (${NAMES.map((_, at) => `$${at + 1}`).join(", ")})`;
  return CONFORMANCE_ROWS.map((row) => ({
    text,
    values: NAMES.map((name) => {
      const value = row[name];
      return value === null || Array.isArray(value) ? value : String(value);
    }),
  }));
}

export function listTransitionInserts(table: string): SqlQuery[] {
  return CONFORMANCE_TRANSITIONS.map(([from, to]) => ({
    text: `INSERT INTO ${table} (from_status, to_status) VALUES ($1, $2)`,
    values: [from, to],
  }));
}

export const CONFORMANCE_GROUP_COLUMNS = [
  "id bigint PRIMARY KEY",
  "size bigint NOT NULL",
  "amount bigint NOT NULL",
];

export function buildConformanceGroupInsert(table: string): SqlQuery {
  return {
    text: `INSERT INTO ${table} (id, size, amount) SELECT * FROM unnest($1::bigint[], $2::bigint[], $3::bigint[])`,
    values: ["id", "size", "amount"].map((name) =>
      CONFORMANCE_GROUP_ROWS.map((row) => String(row[name])),
    ),
  };
}
