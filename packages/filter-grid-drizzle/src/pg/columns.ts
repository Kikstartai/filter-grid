import { SourceError } from "@kikstart/filter-grid";
import {
  getTableColumns,
  getViewSelectedFields,
  is,
  sql,
  type SQL,
} from "drizzle-orm";
import { PgTable, PgView, type PgColumn } from "drizzle-orm/pg-core";

// The application's columns by field key, or a table or view whose column properties are named by field key; the def's key field and a manual order field are among them.
export type GridColumns = PgTable | PgView | Record<string, PgColumn>;

export function listColumns(columns: GridColumns): Record<string, PgColumn> {
  if (is(columns, PgTable)) {
    return getTableColumns(columns);
  }
  if (is(columns, PgView)) {
    return getViewSelectedFields(columns) as Record<string, PgColumn>;
  }
  return columns;
}

export function requireColumn(columns: GridColumns, key: string): PgColumn {
  const map = listColumns(columns);
  const column = Object.hasOwn(map, key) ? map[key] : undefined;
  if (!column) {
    throw new SourceError("unknown_field", { field: key });
  }
  return column;
}
// A value is bound as the request gave it and Postgres reads it as the column's type, so a column's JavaScript mode never reshapes it.
export function param(value: unknown): SQL {
  return sql`${sql.param(value)}`;
}

export const MATCH_NONE: SQL = sql`false`;
