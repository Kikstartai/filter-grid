import { CONFORMANCE_ROWS } from "@kikstart/filter-grid/conformance";
import type { SqlQuery } from "@kikstart/filter-grid-sql";

export const CONFORMANCE_COLUMNS = [
  "id bigint PRIMARY KEY",
  "name text NOT NULL",
  "note text",
  "status text NOT NULL",
  "tag text",
  "qty bigint",
  "amount bigint NOT NULL",
  "day date",
  "at timestamptz NOT NULL",
  "labels text[]",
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
