import type {
  CellEdit,
  GridRow,
  MoveWrite,
  SaveEditsResult,
} from "@kikstart/filter-grid";
import { sql, type SQL } from "drizzle-orm";

import type { GridDb } from "./drizzle";

// The function answers the changed rows as JSON, the form a row takes on the wire.
export async function callMoveFunction(
  db: GridDb,
  fn: SQL,
  writes: MoveWrite[],
): Promise<GridRow[]> {
  const { rows } = await db.execute<{ answer: GridRow[] }>(
    sql`select coalesce(jsonb_agg(to_jsonb(f)), '[]'::jsonb) as answer from ${fn}(${JSON.stringify(writes)}::jsonb) f`,
  );
  return rows[0]?.answer ?? [];
}

export async function callEditFunction(
  db: GridDb,
  fn: SQL,
  edits: CellEdit[],
): Promise<SaveEditsResult> {
  const { rows } = await db.execute<{ answer: SaveEditsResult }>(
    sql`select ${fn}(${JSON.stringify(edits)}::jsonb) as answer`,
  );
  return rows[0].answer;
}
