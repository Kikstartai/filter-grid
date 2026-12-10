import {
  DEFAULT_EDIT_LIMIT,
  type BaseGridDef,
  type CellEdit,
  type GridRow,
  type MoveIntent,
  type SaveEditsResult,
} from "@kikstart/filter-grid";

import { normalizeCellEdits, normalizeMoveWrites } from "@/lib/grid-query";
import { callFunction, type PostgrestClient } from "./data-api-client";

// The list is read here first; the database function, generated from the same def, runs every check again, since the role may call it directly.
export async function dataApiMoveRow(
  dataApi: PostgrestClient,
  fn: string,
  def: BaseGridDef,
  intent: MoveIntent,
): Promise<GridRow[]> {
  return callFunction<GridRow[]>(dataApi, fn, {
    writes: normalizeMoveWrites(def, intent.writes),
  });
}

export async function dataApiSaveEdits(
  dataApi: PostgrestClient,
  fn: string,
  def: BaseGridDef,
  given: CellEdit[],
  editLimit = DEFAULT_EDIT_LIMIT,
): Promise<SaveEditsResult> {
  const edits = normalizeCellEdits(def, given, { editLimit });
  if (edits.length === 0) {
    return { saved: true, rows: [] };
  }
  return callFunction<SaveEditsResult>(dataApi, fn, { edits });
}
