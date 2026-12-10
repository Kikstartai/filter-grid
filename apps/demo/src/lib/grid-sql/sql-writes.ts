import {
  DEFAULT_EDIT_LIMIT,
  SourceError,
  type BaseGridDef,
  type CellEdit,
  type GridRow,
  type MoveIntent,
  type SaveEditsResult,
} from "@kikstart/filter-grid";

import { normalizeCellEdits, normalizeMoveWrites } from "@/lib/grid-query";
import { buildEditSql, readEditResult, type EditResultRow } from "./sql-edits";
import { buildMoveSql, readMoveResult, type MoveResultRow } from "./sql-moves";
import { runSql, toSqlDef, type SqlExecutor } from "./sql-reads";
import type { SqlAuthorize, SqlTransitions, SqlWrite } from "./sql-write";

export interface SqlMoveRules {
  transitions?: SqlTransitions;
  authorize?: SqlAuthorize;
}

export interface SqlEditRules extends SqlMoveRules {
  fields: string[];
  editLimit?: number;
}

// Every write, a save or a move, passes the application's one authorize hook once its list is read, so a lane change is authorized alike whether it is an edit or a move.
async function authorizeWrite(
  authorize: SqlAuthorize | undefined,
  write: SqlWrite,
): Promise<void> {
  const refused = (await authorize?.(write)) ?? null;
  if (refused) {
    throw new SourceError(refused.code, refused.params);
  }
}

export async function sqlMoveRow(
  execute: SqlExecutor,
  table: string,
  given: BaseGridDef,
  intent: MoveIntent,
  rules: SqlMoveRules = {},
): Promise<GridRow[]> {
  const def = toSqlDef(table, given);
  const writes = normalizeMoveWrites(def, intent.writes);
  await authorizeWrite(rules.authorize, { type: "move", writes });
  const [result] = await runSql<MoveResultRow>(
    execute,
    buildMoveSql(def, writes, rules.transitions ?? null),
  );
  return readMoveResult(result);
}

export async function sqlSaveEdits(
  execute: SqlExecutor,
  table: string,
  given: BaseGridDef,
  cellEdits: CellEdit[],
  rules: SqlEditRules,
): Promise<SaveEditsResult> {
  const def = toSqlDef(table, given);
  const editLimit = rules.editLimit ?? DEFAULT_EDIT_LIMIT;
  const edits = normalizeCellEdits(def, cellEdits, { editLimit });
  if (edits.length === 0) {
    return { saved: true, rows: [] };
  }
  await authorizeWrite(rules.authorize, { type: "edits", edits });
  const [result] = await runSql<EditResultRow>(
    execute,
    buildEditSql(def, edits, {
      fields: rules.fields,
      transitions: rules.transitions ?? null,
      editLimit,
    }),
  );
  return readEditResult(result);
}
