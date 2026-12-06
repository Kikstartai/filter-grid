import {
  CELL_DAY,
  CELL_INSTANT,
  CELL_TEXT_MAX_LENGTH,
  DEFAULT_EDIT_LIMIT,
  EDIT_CHECKS,
  getField,
  getLaneField,
  listCellChecks,
  listCellShapeChecks,
  listEditableFields,
  resolveCellComparison,
  resolveKeyField,
  resolveMaxValues,
  resolveMoveKeyType,
  SourceError,
  toEditListParams,
  UUID,
  type BaseFieldDef,
  type CellCheck,
  type CellEdit,
  type CellTest,
  type EditFailure,
  type EditTest,
  type GridRow,
  type ProblemParams,
  type SaveEditsResult,
} from "@kikstart/filter-grid";

import {
  identifier,
  quoteName,
  readExpression,
  selectList,
  SQL_CASTS,
} from "./sql.ts";
import type { SqlQuery } from "./sql.ts";
import type { SqlGridDef } from "./sql-def.ts";
import {
  literal,
  pickDollarQuote,
  printGrants,
  printKeyTest,
  printLaneStep,
  textArray,
  type SqlTransitions,
  type WriteFunctionOptions,
} from "./sql-write.ts";

export interface EditStatementOptions {
  fields: string[];
  transitions: SqlTransitions | null;
  editLimit?: number;
}

export interface EditFunctionOptions extends WriteFunctionOptions {
  fields: string[];
  editLimit?: number;
}

export interface EditResultRow {
  code: string | null;
  params: ProblemParams | null;
  failures: EditFailure[] | null;
  rows: GridRow[] | null;
}

interface EditColumns {
  def: SqlGridDef;
  key: BaseFieldDef;
  fields: BaseFieldDef[];
  editable: BaseFieldDef[];
  lane: BaseFieldDef | null;
  transitions: SqlTransitions | null;
  editLimit: number;
}

function readColumns(
  def: SqlGridDef,
  options: EditStatementOptions,
): EditColumns {
  resolveMoveKeyType(def);
  const editable = listEditableFields(def, options.fields).map(
    (key) => getField(def, key) as BaseFieldDef,
  );
  const lane = getLaneField(def);
  return {
    def,
    key: getField(def, resolveKeyField(def)) as BaseFieldDef,
    fields: def.fields,
    editable,
    lane: lane !== null && editable.includes(lane) ? lane : null,
    transitions: options.transitions,
    editLimit: options.editLimit ?? DEFAULT_EDIT_LIMIT,
  };
}

const ITEMS = (value: string) =>
  `jsonb_array_elements(CASE WHEN jsonb_typeof(${value}) = 'array' THEN ${value} ELSE '[]'::jsonb END)`;

// Core's cell tests printed over a JSON value, each guarding the casts of those after it; a JSON string holds no NUL, so the string test needs no NUL test.
function printCellTest(
  field: BaseFieldDef,
  test: CellTest,
  value: string,
): string {
  const text = `(${value} #>> '{}')`;
  const options = textArray((field.options ?? []).map((item) => item.value));
  switch (test) {
    case "string":
      return `jsonb_typeof(${value}) = 'string'`;
    case "text_length":
      return `length(${text}) <= ${CELL_TEXT_MAX_LENGTH}`;
    case "uuid":
      return `(jsonb_typeof(${value}) = 'string' AND ${text} ~* ${literal(UUID.source)})`;
    case "option":
      return `${text} = ANY(${options})`;
    case "safe_integer":
      return `(jsonb_typeof(${value}) = 'number' AND CASE WHEN jsonb_typeof(${value}) = 'number' THEN ${text}::numeric = trunc(${text}::numeric) AND abs(${text}::numeric) <= ${Number.MAX_SAFE_INTEGER} ELSE false END)`;
    case "number":
      return `jsonb_typeof(${value}) = 'number'`;
    case "boolean":
      return `jsonb_typeof(${value}) = 'boolean'`;
    case "day":
      return `(jsonb_typeof(${value}) = 'string' AND ${text} ~ ${literal(CELL_DAY.source)} AND pg_input_is_valid(${text}, 'date'))`;
    case "instant":
      return `(jsonb_typeof(${value}) = 'string' AND ${text} ~ ${literal(CELL_INSTANT.source)} AND pg_input_is_valid(left(${text}, 10), 'date'))`;
    case "strings":
      return `(jsonb_typeof(${value}) = 'array' AND NOT EXISTS (SELECT 1 FROM ${ITEMS(value)} x(i) WHERE jsonb_typeof(x.i) <> 'string'))`;
    case "item_list":
      return `(jsonb_typeof(${value}) = 'array' AND NOT EXISTS (SELECT 1 FROM ${ITEMS(value)} x(i) WHERE jsonb_typeof(x.i) <> 'string' OR x.i = '""'::jsonb))`;
    case "list_length":
      return `jsonb_array_length(${value}) <= ${resolveMaxValues(field)}`;
    case "distinct":
      return `(SELECT count(DISTINCT x.i) = count(*) FROM ${ITEMS(value)} x(i))`;
    case "item_option":
      return `NOT EXISTS (SELECT 1 FROM ${ITEMS(value)} x(i) WHERE x.i #>> '{}' <> ALL(${options}))`;
    case "item_length":
      return `NOT EXISTS (SELECT 1 FROM ${ITEMS(value)} x(i) WHERE length(x.i #>> '{}') > ${CELL_TEXT_MAX_LENGTH})`;
    default: {
      const unknown: never = test;
      throw new Error(`unknown cell test ${String(unknown)}`);
    }
  }
}

// The index of the first check a value fails, -1 for a blank on a field that needs a value, or null when it passes.
function printFailedCheck(
  field: BaseFieldDef,
  checks: CellCheck[],
  value: string,
): string {
  const tests = checks.map(
    (item, at) =>
      `WHEN NOT ${printCellTest(field, item.test, value)} THEN ${at}`,
  );
  return `CASE ${tests.join(" ")} END`;
}

// Core's resolveCellBlank and validateCellValue printed.
function printValueCheck(field: BaseFieldDef, value: string): string {
  const blank = [
    `jsonb_typeof(${value}) = 'null'`,
    ...(field.type === "text" ? [`${value} = '""'::jsonb`] : []),
  ].join(" OR ");
  const empty =
    field.type === "array"
      ? `WHEN jsonb_typeof(${value}) = 'array' AND jsonb_array_length(${value}) = 0 THEN NULL `
      : "";
  const required = field.nullable === true ? "NULL" : "-1";
  return `CASE ${empty}WHEN ${blank} THEN ${required} ELSE ${printFailedCheck(field, listCellChecks(field), value)} END`;
}

function printShapeCheck(field: BaseFieldDef, value: string): string {
  return `(jsonb_typeof(${value}) = 'null' OR ${printFailedCheck(field, listCellShapeChecks(field), value)} IS NULL)`;
}

// A cell names its field at run time, so each per-field expression is chosen by the field's name.
function printByField(
  fields: BaseFieldDef[],
  print: (field: BaseFieldDef) => string,
  otherwise: string,
  name = "k.field",
): string {
  if (fields.length === 0) {
    return otherwise;
  }
  const cases = fields.map(
    (field) => `WHEN ${literal(field.key)} THEN ${print(field)}`,
  );
  return `CASE ${name} ${cases.join(" ")} ELSE ${otherwise} END`;
}

// The expected value as its column's type, read only once its shape holds.
function readJsonAs(field: BaseFieldDef, value: string): string {
  if (field.type === "array") {
    return `CASE WHEN jsonb_typeof(${value}) = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(${value})) END`;
  }
  const text = `(${value} #>> '{}')`;
  const cast = SQL_CASTS[field.type];
  return cast === "text" ? text : `${text}::${cast}`;
}

// The SQL that guards a save compares as core's sameCellValue does.
function printDiffers(
  field: BaseFieldDef,
  held: string,
  expected: string,
): string {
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

function printListFailure(test: EditTest, columns: EditColumns): string {
  switch (test) {
    case "list":
      return `NOT (coalesce(jsonb_typeof((SELECT g.v FROM given g)) = 'array', false) AND coalesce(bool_and(k.typed), true))`;
    case "limit":
      return `count(*) > ${columns.editLimit}`;
    case "key":
      return "coalesce(bool_or(k.key IS NULL), false)";
    case "repeated":
      return "coalesce(bool_or(k.repeat), false)";
    case "expected":
      return "NOT coalesce(bool_and(k.shaped), true)";
    default:
      return "false";
  }
}

function printListValue(test: EditTest): string {
  switch (test) {
    case "repeated":
      return "(array_agg(k.field ORDER BY k.at) FILTER (WHERE k.repeat))[1]";
    case "expected":
      return "(array_agg(k.field ORDER BY k.at) FILTER (WHERE NOT k.shaped))[1]";
    default:
      return "NULL::text";
  }
}

function listListChecks(): { at: number; test: EditTest }[] {
  return EDIT_CHECKS.flatMap((check, at) =>
    check.phase === "list" ? [{ at, test: check.test }] : [],
  );
}

function printShape(columns: EditColumns): string {
  const checks = listListChecks();
  const failed = checks.map(
    (item) => `WHEN ${printListFailure(item.test, columns)} THEN ${item.at}`,
  );
  const value = checks.map(
    (item) =>
      `WHEN ${printListFailure(item.test, columns)} THEN ${printListValue(item.test)}`,
  );
  return `SELECT CASE ${failed.join(" ")} END AS failed, CASE ${value.join(" ")} END AS value FROM k`;
}

function printRefusal(columns: EditColumns): { code: string; params: string } {
  const checks = listListChecks();
  const codes = checks.map(
    (item) =>
      `WHEN ${item.at} THEN ${literal(EDIT_CHECKS[item.at].code ?? "")}`,
  );
  const params = checks.map((item) => {
    const fixed = toEditListParams(columns.def, item.test, columns, "");
    const value = printListValue(item.test);
    const printed =
      value === "NULL::text"
        ? `${literal(JSON.stringify(fixed))}::jsonb`
        : "jsonb_build_object('field', s.value)";
    return `WHEN ${item.at} THEN ${printed}`;
  });
  return {
    code: `CASE s.failed ${codes.join(" ")} END`,
    params: `CASE s.failed ${params.join(" ")} END`,
  };
}

// A cell's code and params: the first cell or rows check it fails, the value check's from the field's own cell checks.
function printCellFailure(columns: EditColumns): {
  code: string;
  params: string;
} {
  const { editable, lane, transitions } = columns;
  const valueCode = printByField(
    editable,
    (field) => {
      const codes = listCellChecks(field).map(
        (item, at) => `WHEN ${at} THEN ${literal(item.code)}`,
      );
      return `CASE k.value_failed WHEN -1 THEN 'required' ${codes.join(" ")} END`;
    },
    "NULL::text",
  );
  const valueParams = printByField(
    editable,
    (field) => {
      const params = listCellChecks(field).map(
        (item, at) =>
          `WHEN ${at} THEN ${literal(JSON.stringify(item.params))}::jsonb`,
      );
      return `CASE k.value_failed ${params.join(" ")} ELSE '{}'::jsonb END`;
    },
    "'{}'::jsonb",
  );
  const step =
    lane === null
      ? "false"
      : `k.field = ${literal(lane.key)} AND NOT ${printLaneStep(lane, transitions, "coalesce(k.expected #>> '{}', '')", "coalesce(k.value #>> '{}', '')")}`;
  const differs = printByField(
    editable,
    (field) =>
      printDiffers(
        field,
        `l.${identifier(field.key)}`,
        readJsonAs(field, "k.expected"),
      ),
    "false",
  );
  const editableKeys = textArray(editable.map((field) => field.key));
  const code = `CASE
      WHEN NOT k.field = ANY(${editableKeys}) THEN 'not_editable'
      WHEN k.value_failed IS NOT NULL THEN ${valueCode}
      WHEN ${step} THEN 'transition_refused'
      WHEN l.${identifier(columns.key.key)} IS NULL THEN 'unknown_row'
      WHEN ${differs} THEN 'conflict'
    END`;
  const params = `CASE
      WHEN NOT k.field = ANY(${editableKeys}) THEN '{}'::jsonb
      WHEN k.value_failed IS NOT NULL THEN ${valueParams}
      WHEN ${step} THEN jsonb_build_object('to', coalesce(k.value #>> '{}', ''))
      ELSE '{}'::jsonb
    END`;
  return { code, params };
}

function printCurrent(columns: EditColumns): string {
  return printByField(
    columns.editable,
    (field) =>
      `to_jsonb(${readExpression(field, `l.${identifier(field.key)}`)})`,
    "NULL::jsonb",
  );
}

function printSet(field: BaseFieldDef): string {
  const value = `r.vals->${literal(field.key)}`;
  return `${quoteName(field.key)} = CASE WHEN r.vals ? ${literal(field.key)} THEN ${readJsonAs(field, value)} ELSE t.${identifier(field.key)} END`;
}

// The checks are core's EDIT_CHECKS printed in their order, with each cell's value checked by core's cell checks; every cast waits on the test that makes it safe, so any input is answered with a refusal and never a database error, and rows are locked only once the list itself holds.
function printEditStatement(
  columns: EditColumns,
  answer: string,
  into: string,
): string {
  const { def, key, fields, editable } = columns;
  const table = quoteName(def.relation);
  const keyColumn = identifier(key.key);
  const refusal = printRefusal(columns);
  const cell = printCellFailure(columns);
  const shaped = printByField(
    fields,
    (field) => printShapeCheck(field, "w.expected"),
    "true",
    "w.field",
  );
  const valueFailed = printByField(
    editable,
    (field) => printValueCheck(field, "k.value"),
    "NULL::integer",
  );
  const sets =
    editable.length === 0
      ? `${quoteName(key.key)} = t.${keyColumn}`
      : editable.map(printSet).join(", ");
  return `WITH given AS (
  SELECT $1::jsonb AS v
), e AS (
  SELECT x.v, x.at FROM given g
  CROSS JOIN LATERAL ${ITEMS("g.v")} WITH ORDINALITY AS x(v, at)
), w AS (
  SELECT e.at,
    CASE WHEN jsonb_typeof(e.v->'id') = 'string' THEN e.v->>'id' END AS id,
    CASE WHEN jsonb_typeof(e.v->'field') = 'string' THEN e.v->>'field' END AS field,
    e.v->'value' AS value,
    e.v->'expected' AS expected,
    coalesce(jsonb_typeof(e.v) = 'object'
      AND jsonb_typeof(e.v->'id') = 'string'
      AND jsonb_typeof(e.v->'field') = 'string'
      AND e.v ? 'value' AND e.v ? 'expected', false) AS typed
  FROM e
), c AS (
  SELECT w.*,
    CASE WHEN ${printKeyTest(resolveMoveKeyType(def), "w.id")} THEN w.id::${SQL_CASTS[key.type]} END AS key,
    coalesce(${shaped}, true) AS shaped
  FROM w
), k AS (
  SELECT c.*,
    c.key IS NOT NULL AND row_number() OVER (PARTITION BY c.key, c.field ORDER BY c.at) > 1 AS repeat
  FROM c
), shape AS (
  ${printShape(columns)}
), locked AS (
  SELECT t.* FROM ${table} t
  WHERE t.${keyColumn} IN (SELECT k.key FROM k) AND (SELECT s.failed FROM shape s) IS NULL
  ORDER BY t.${keyColumn}
  FOR UPDATE OF t
), valued AS (
  SELECT k.*, ${valueFailed} AS value_failed FROM k
), checked AS (
  SELECT k.at, k.key, k.field,
    ${cell.code} AS code,
    ${cell.params} AS params,
    ${printCurrent(columns)} AS current
  FROM valued k LEFT JOIN locked l ON l.${keyColumn} = k.key
  WHERE (SELECT s.failed FROM shape s) IS NULL
), failed AS (
  SELECT jsonb_agg(CASE WHEN f.code = 'conflict'
      THEN jsonb_build_object('id', f.key::text, 'field', f.field, 'code', f.code, 'params', jsonb_build_object('field', f.field) || f.params, 'current', f.current)
      ELSE jsonb_build_object('id', f.key::text, 'field', f.field, 'code', f.code, 'params', jsonb_build_object('field', f.field) || f.params)
    END ORDER BY f.at) AS failures
  FROM checked f WHERE f.code IS NOT NULL
), r AS (
  SELECT k.key, jsonb_object_agg(k.field, k.value) AS vals FROM k WHERE k.key IS NOT NULL AND k.field IS NOT NULL GROUP BY k.key
), written AS (
  UPDATE ${table} AS t SET ${sets}
  FROM r
  WHERE t.${keyColumn} = r.key
    AND (SELECT s.failed FROM shape s) IS NULL
    AND (SELECT f.failures FROM failed f) IS NULL
  RETURNING t.*
)
SELECT ${refusal.code} AS code, ${refusal.params} AS params, (SELECT f.failures FROM failed f) AS failures, ${answer}${into}
FROM shape s`;
}

// One statement is one transaction: it checks the list as core does, locks the edited rows in key order, checks every cell, writes all of them only when every one holds, and reads the written rows back as the page reads them.
export function buildEditSql(
  def: SqlGridDef,
  edits: CellEdit[],
  options: EditStatementOptions,
): SqlQuery {
  const columns = readColumns(def, options);
  return {
    text: printEditStatement(
      columns,
      `(SELECT json_agg(saved) FROM (SELECT ${selectList(def)} FROM written t) saved) AS rows`,
      "",
    ),
    values: [JSON.stringify(edits)],
  };
}

export function readEditResult(
  result: EditResultRow | undefined,
): SaveEditsResult {
  if (result?.code) {
    throw new SourceError(result.code, result.params ?? {});
  }
  const failures = result?.failures ?? [];
  return failures.length > 0
    ? { saved: false, failures }
    : { saved: true, rows: result?.rows ?? [] };
}

// The same statement as a database function for a source that can only call one, such as PostgREST: it raises a list refusal as its code with the params as JSON in the detail, and answers { saved, failures } or { saved, rows } with the written rows of the relation it returns.
export function printEditFunctionSql(
  def: SqlGridDef,
  options: EditFunctionOptions,
): string {
  const columns = readColumns(def, options);
  const name = quoteName(options.name);
  const returns = quoteName(options.returns);
  const keyColumn = identifier(columns.key.key);
  const statement = printEditStatement(
    columns,
    `(SELECT array_agg(t.${keyColumn}) FROM written t) AS written`,
    "\n  INTO refused_code, refused_params, failures, written_keys",
  );
  const quote = pickDollarQuote(statement);
  return `CREATE OR REPLACE FUNCTION ${name}(edits jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ${quoteName(options.schema)}, pg_temp AS ${quote}
DECLARE
  refused_code text;
  refused_params jsonb;
  failures jsonb;
  written_keys ${SQL_CASTS[columns.key.type]}[];
BEGIN
${statement};
  IF refused_code IS NOT NULL THEN
    RAISE EXCEPTION USING MESSAGE = refused_code, DETAIL = refused_params::text;
  END IF;
  IF failures IS NOT NULL THEN
    RETURN jsonb_build_object('saved', false, 'failures', failures);
  END IF;
  RETURN jsonb_build_object('saved', true, 'rows', coalesce((SELECT jsonb_agg(to_jsonb(g)) FROM ${returns} g WHERE g.${keyColumn} = ANY(written_keys)), '[]'::jsonb));
END
${quote};

${printGrants(name, options.roles)}`;
}
