import {
  getRequestedRowKey,
  resolveKeyField,
  toWireRows,
  getField,
  type BaseGridDef,
  type GridRow,
} from "@kikstart/filter-grid";
import type { PgTable } from "drizzle-orm/pg-core";

import { requireColumn } from "./columns.ts";
import { compare } from "./filters.ts";
import type { GridDatabase } from "./paginate.ts";

export async function drizzleRow(
  db: GridDatabase,
  table: PgTable,
  def: BaseGridDef,
  key: string,
): Promise<GridRow | null> {
  const wanted = getRequestedRowKey(def, key);
  const field = getField(def, resolveKeyField(def));
  if (wanted === null || !field) {
    return null;
  }
  const [row] = await db
    .select()
    .from(table)
    .where(compare(requireColumn(table, field.key), field, "eq", wanted))
    .limit(1);
  return row ? toWireRows(def, [row as GridRow])[0] : null;
}
