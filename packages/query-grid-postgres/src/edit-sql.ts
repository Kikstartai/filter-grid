import {
  getField,
  resolveCellComparison,
  resolveKeyField,
  toEditFailure,
  type BaseFieldDef,
  type CellEdit,
  type EditFailure,
  type GridRow,
  type GridValue,
} from "@kikstart/query-grid";

import {
  identifier,
  QueryRejected,
  readExpression,
  selectList,
  SQL_CASTS,
  type SqlQuery,
  type SqlValue,
} from "./sql-builder.ts";
import type { PostgresGridDef } from "./storage.ts";

// Postgres takes at most 65,535 bound values in one statement.
const BIND_MAX = 65_535;

export interface EditCheckRow {
  k: string;
  missing: boolean;
  [column: string]: unknown;
}

export interface EditResultRow {
  failures: EditCheckRow[] | null;
  rows: GridRow[] | null;
}

export interface EditSql extends SqlQuery {
  fields: BaseFieldDef[];
}

function castOf(field: BaseFieldDef): string {
  const cast = SQL_CASTS[field.type];
  return field.type === "array" ? `${cast}[]` : cast;
}

function toSqlValue(value: GridValue): SqlValue {
  if (value === null || Array.isArray(value)) {
    return value;
  }
  return String(value);
}

function differs(field: BaseFieldDef, held: string, expected: string): string {
  switch (resolveCellComparison(field)) {
    case "minute":
      return `date_trunc('minute', ${held}) IS DISTINCT FROM date_trunc('minute', ${expected})`;
    case "float":
      return `${held}::float8 IS DISTINCT FROM ${expected}::float8`;
    case "blank_text":
      return `coalesce(${held}, '') IS DISTINCT FROM coalesce(${expected}, '')`;
    case "exact":
      return `${held} IS DISTINCT FROM ${expected}`;
  }
}

function listEditedFields(
  def: PostgresGridDef,
  edits: CellEdit[],
): BaseFieldDef[] {
  const keys = new Set(edits.map((edit) => edit.field));
  return def.fields.filter((field) => keys.has(field.key));
}

// One statement is one transaction: it locks the edited rows in key order, compares every expected value with the value the row now holds, writes all the cells only when every one still matches, and reads the written rows back as the page reads them.
export function buildEditSql(def: PostgresGridDef, edits: CellEdit[]): EditSql {
  const keyField = getField(def, resolveKeyField(def));
  const fields = listEditedFields(def, edits);
  if (!keyField || fields.length === 0) {
    throw new QueryRejected("not_found");
  }
  const perRow = fields.length * 3 + 1;
  const rowCount = new Set(edits.map((edit) => edit.id)).size;
  if (rowCount * perRow > BIND_MAX) {
    throw new QueryRejected("too_many_edits", "too_many_edits", {
      max: Math.floor(BIND_MAX / perRow),
    });
  }
  const table = identifier(def.table);
  const key = identifier(keyField.key);
  const values: SqlValue[] = [];
  const place = (value: SqlValue, cast: string) => {
    values.push(value);
    return `$${values.length}::${cast}`;
  };
  const byRow = new Map<string, Map<string, CellEdit>>();
  for (const edit of edits) {
    const cells = byRow.get(edit.id) ?? new Map<string, CellEdit>();
    cells.set(edit.field, edit);
    byRow.set(edit.id, cells);
  }
  const tuples = [...byRow].map(([id, cells]) => {
    const parts = fields.flatMap((field) => {
      const edit = cells.get(field.key);
      const cast = castOf(field);
      return [
        place(edit ? "true" : "false", "boolean"),
        place(edit ? toSqlValue(edit.value) : null, cast),
        place(edit ? toSqlValue(edit.expected) : null, cast),
      ];
    });
    return `(${[place(id, SQL_CASTS[keyField.type]), ...parts].join(", ")})`;
  });
  const names = fields.flatMap((_, at) => [`s${at}`, `n${at}`, `o${at}`]);
  const checks = fields.flatMap((field, at) => {
    const held = `l.${identifier(field.key)}`;
    return [
      `coalesce(i.s${at} AND ${differs(field, held, `i.o${at}`)}, false) AS c${at}`,
      `${readExpression(field, held)} AS v${at}`,
    ];
  });
  const failed = ["missing", ...fields.map((_, at) => `c${at}`)].join(" OR ");
  const sets = fields.map((field, at) => {
    const column = identifier(field.key);
    return `${column} = CASE WHEN i.s${at} THEN i.n${at} ELSE t.${column} END`;
  });
  const text = `WITH input (k, ${names.join(", ")}) AS (
  VALUES ${tuples.join(",\n    ")}
), locked AS (
  SELECT t.* FROM ${table} t
  WHERE t.${key} IN (SELECT k FROM input)
  ORDER BY t.${key}
  FOR UPDATE
), checked AS (
  SELECT i.k::text AS k, l.${key} IS NULL AS missing,
    ${checks.join(",\n    ")}
  FROM input i LEFT JOIN locked l ON l.${key} = i.k
), written AS (
  UPDATE ${table} AS t SET ${sets.join(", ")}
  FROM input i
  WHERE t.${key} = i.k AND NOT EXISTS (SELECT 1 FROM checked WHERE ${failed})
  RETURNING t.*
)
SELECT
  (SELECT json_agg(checked) FROM checked WHERE ${failed}) AS failures,
  (SELECT json_agg(saved) FROM (SELECT ${selectList(def)} FROM written t) saved) AS rows`;
  return { text, values, fields };
}

export function listEditFailures(
  sql: EditSql,
  edits: CellEdit[],
  failed: EditCheckRow[],
): EditFailure[] {
  const byId = new Map(failed.map((row) => [row.k, row]));
  return edits.flatMap((edit): EditFailure[] => {
    const row = byId.get(edit.id);
    if (!row) {
      return [];
    }
    if (row.missing) {
      return [toEditFailure(edit, "unknown_row")];
    }
    const at = sql.fields.findIndex((field) => field.key === edit.field);
    if (row[`c${at}`] !== true) {
      return [];
    }
    return [
      {
        ...toEditFailure(edit, "conflict"),
        current: row[`v${at}`] as GridValue,
      },
    ];
  });
}
