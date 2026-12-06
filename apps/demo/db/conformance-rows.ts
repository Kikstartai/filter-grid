import {
  CONFORMANCE_ROWS,
  CONFORMANCE_TRANSITIONS,
} from "@kikstart/filter-grid/conformance";
import type { SqlQuery } from "@kikstart/filter-grid-sql";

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

export function listConformanceInserts(relation: string): SqlQuery[] {
  const text = `INSERT INTO ${relation} (${NAMES.join(", ")}) VALUES (${NAMES.map((_, at) => `$${at + 1}`).join(", ")})`;
  return CONFORMANCE_ROWS.map((row) => ({
    text,
    values: NAMES.map((name) => {
      const value = row[name];
      return value === null || Array.isArray(value) ? value : String(value);
    }),
  }));
}

export function listTransitionInserts(relation: string): SqlQuery[] {
  return CONFORMANCE_TRANSITIONS.map(([from, to]) => ({
    text: `INSERT INTO ${relation} (from_status, to_status) VALUES ($1, $2)`,
    values: [from, to],
  }));
}
