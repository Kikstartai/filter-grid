import {
  DEFAULT_EDIT_LIMIT,
  normalizeCellEdits,
  normalizeMoveWrites,
  type CellEdit,
  type GridRow,
  type MoveWrite,
  type SaveEditsResult,
} from "@kikstart/filter-grid";
import type { GridPagination } from "@/lib/grid-query";

import { callFunction, type PostgrestClient } from "./data-api-client";

// Core reads the list first; the database function, generated from the same def, runs every check again, since the role may call it directly.
export async function dataApiMoveRows(
  dataApi: PostgrestClient,
  fn: string,
  config: GridPagination,
  writes: MoveWrite[],
): Promise<GridRow[]> {
  return callFunction<GridRow[]>(dataApi, fn, {
    writes: normalizeMoveWrites(config.grid, writes),
  });
}

export async function dataApiSaveEdits(
  dataApi: PostgrestClient,
  fn: string,
  config: GridPagination,
  given: CellEdit[],
  editLimit = DEFAULT_EDIT_LIMIT,
): Promise<SaveEditsResult> {
  const edits = normalizeCellEdits(config.grid, given, { editLimit });
  if (edits.length === 0) {
    return { saved: true, rows: [] };
  }
  return callFunction<SaveEditsResult>(dataApi, fn, { edits });
}
