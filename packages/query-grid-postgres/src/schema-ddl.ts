import {
  getReorderField,
  listAggregateBy,
  listGridIndexes,
  resolveKeyField,
  listArrayIndexed,
  listSearchFields,
  listSortIndexes,
  listTextIndexed,
  type SortIndexDef,
} from "@kikstart/query-grid";

import {
  describeArrayIndex,
  describeSearch,
  describeIndex,
  describeTextIndex,
  validateGridDef,
} from "./index-defs.ts";
import {
  identifier,
  searchExpression,
  shortenIdentifier,
  sumColumn,
} from "./sql-builder.ts";
import type { PostgresGridDef } from "./storage.ts";

export type IndexKind = "ordered" | "search" | "text" | "array";

export interface IndexDdl {
  note: string;
  name: string;
  kind: IndexKind;
  method: "btree" | "gin";
  columns: string[];
  ddl: string;
}

export interface PgIndexRow {
  indexname: string;
  indexdef: string;
  valid?: boolean;
}

export interface AggregateObjects {
  table: string;
  pending: string;
  columns: string[];
  functions: string[];
  triggers: string[];
}

export interface MigrationOptions {
  concurrently?: boolean;
}

export interface MigrationStep {
  note: string;
  sql: string;
  transaction: boolean;
}

export interface TableMigration {
  table: string;
  steps: MigrationStep[];
  sql: string;
}

const TRGM_OPS = "gin_trgm_ops";
const BACKFILLED = "backfilled";
const ROW_COUNT = "row_count";
const AUTO_PREFIX = "auto_";

function createIndex(concurrently: boolean): string {
  return concurrently
    ? "CREATE INDEX CONCURRENTLY IF NOT EXISTS"
    : "CREATE INDEX IF NOT EXISTS";
}

function searchIndex(
  def: PostgresGridDef,
  search: string[],
  concurrently: boolean,
): IndexDdl {
  const table = identifier(def.table);
  const name = shortenIdentifier(`${AUTO_PREFIX}${table}_search`);
  return {
    note: describeSearch(search),
    name,
    kind: "search",
    method: "gin",
    columns: search.map(identifier),
    ddl: `${createIndex(concurrently)} ${name} ON ${table} USING gin ((${searchExpression(def)}) ${TRGM_OPS});`,
  };
}

function indexDdl(
  def: PostgresGridDef,
  index: SortIndexDef,
  concurrently: boolean,
): IndexDdl {
  const table = identifier(def.table);
  const create = createIndex(concurrently);
  const order = [...index.filter, ...index.sort];
  const columns = [...order, resolveKeyField(def)]
    .map(identifier)
    .filter((column, position, all) => all.indexOf(column) === position);
  const name = shortenIdentifier(`${AUTO_PREFIX}${table}_${order.join("__")}`);
  return {
    note: describeIndex(index),
    name,
    kind: "ordered",
    method: "btree",
    columns,
    ddl: `${create} ${name} ON ${table} USING btree (${columns.join(", ")});`,
  };
}

interface FieldIndexKind {
  suffix: string;
  ops: string;
  describe: (column: string) => string;
}

const FIELD_INDEXES: Record<"text" | "array", FieldIndexKind> = {
  text: { suffix: "trgm", ops: ` ${TRGM_OPS}`, describe: describeTextIndex },
  array: { suffix: "overlap", ops: "", describe: describeArrayIndex },
};

function fieldIndex(
  def: PostgresGridDef,
  key: string,
  kind: "text" | "array",
  concurrently: boolean,
): IndexDdl {
  const { suffix, ops, describe } = FIELD_INDEXES[kind];
  const table = identifier(def.table);
  const column = identifier(key);
  const name = shortenIdentifier(`${AUTO_PREFIX}${table}_${column}_${suffix}`);
  return {
    note: describe(column),
    name,
    kind,
    method: "gin",
    columns: [column],
    ddl: `${createIndex(concurrently)} ${name} ON ${table} USING gin (${column}${ops});`,
  };
}

export function listIndexDdl(
  def: PostgresGridDef,
  options: MigrationOptions = {},
): IndexDdl[] {
  const concurrently = options.concurrently ?? true;
  const indexes = listGridIndexes(def);
  const ordered = listSortIndexes(indexes).map((index) =>
    indexDdl(def, index, concurrently),
  );
  const search = listSearchFields(def);
  return [
    ...ordered,
    ...(search.length > 0 ? [searchIndex(def, search, concurrently)] : []),
    ...listTextIndexed(indexes).map((key) =>
      fieldIndex(def, key, "text", concurrently),
    ),
    ...listArrayIndexed(indexes).map((key) =>
      fieldIndex(def, key, "array", concurrently),
    ),
  ];
}

export function listAggregateObjects(
  def: PostgresGridDef,
): AggregateObjects | null {
  const keys = listAggregateBy(def);
  if (!def.aggregateTable || keys.length === 0) {
    return null;
  }
  const table = identifier(def.aggregateTable);
  return {
    table,
    pending: shortenIdentifier(`${table}_pending`),
    columns: [
      ...keys.map(identifier),
      ROW_COUNT,
      ...(def.totalFields ?? []).map(sumColumn),
    ],
    functions: [shortenIdentifier(`${table}_bump`)],
    triggers: [
      shortenIdentifier(`${table}_on_insert`),
      shortenIdentifier(`${table}_on_delete`),
      shortenIdentifier(`${table}_on_update`),
    ],
  };
}

function aggregateSteps(def: PostgresGridDef): MigrationStep[] {
  const objects = listAggregateObjects(def);
  if (!objects) {
    return [];
  }
  const table = identifier(def.table);
  const keys = listAggregateBy(def).map(identifier);
  const key = keys.join(", ");
  const params = keys.map((_, at) => `p_key${at + 1}`);
  const totals = (def.totalFields ?? []).map(identifier);
  const sums = totals.map(sumColumn);
  const counted = [ROW_COUNT, ...sums];
  const ct = objects.table;
  const pending = objects.pending;
  const [bump] = objects.functions;
  const [onInsert, onDelete, onUpdate] = objects.triggers;
  const columns = objects.columns.join(", ");
  const amounts = (row: string, sign: string) =>
    `ARRAY[${totals.map((total) => `${sign}${row}.${total}`).join(", ")}]::bigint[]`;
  const changed = [...keys, ...totals]
    .map((name) => `OLD.${name} IS DISTINCT FROM NEW.${name}`)
    .join(" OR ");
  const bumped = [
    ...params,
    "p_rows",
    ...sums.map((_, at) => `p_sums[${at + 1}]`),
  ].join(", ");
  const signature = `${bump}(${params.map((param) => `${param} text`).join(", ")}, p_rows bigint, p_sums bigint[]) RETURNS void LANGUAGE sql`;
  const passed = (row: string) =>
    keys.map((name) => `${row}.${name}`).join(", ");
  const lock = `LOCK TABLE ${table} IN SHARE ROW EXCLUSIVE MODE;`;
  const bumpAggregate = `INSERT INTO ${ct} (${columns}) VALUES (${bumped})
  ON CONFLICT (${key}) DO UPDATE SET ${counted.map((name) => `${name} = ${ct}.${name} + EXCLUDED.${name}`).join(", ")};`;
  const skipWithoutPending = `IF to_regclass('${pending}') IS NULL THEN
    RETURN;
  END IF;`;
  const keyColumns = keys.map((name) => `${name} text NOT NULL`);
  const pendingColumns = [
    ...keyColumns,
    ...counted.map((name) => `${name} bigint NOT NULL`),
  ].join(", ");
  const install = [
    "BEGIN;",
    lock,
    `CREATE TABLE IF NOT EXISTS ${ct} (${[...keyColumns, `${ROW_COUNT} bigint NOT NULL DEFAULT 0`, `PRIMARY KEY (${key})`].join(", ")});`,
    ...(sums.length > 0
      ? [
          `ALTER TABLE ${ct} ${sums.map((sum) => `ADD COLUMN IF NOT EXISTS ${sum} bigint NOT NULL DEFAULT 0`).join(", ")};`,
        ]
      : []),
    `DROP TABLE IF EXISTS ${pending};`,
    `CREATE TABLE ${pending} (${pendingColumns});`,
    `DROP FUNCTION IF EXISTS ${bump}(${[...keys.map(() => "text"), "bigint", "bigint[]"].join(", ")});`,
    `CREATE OR REPLACE FUNCTION ${signature} AS $$
  ${bumpAggregate}
  INSERT INTO ${pending} (${columns}) VALUES (${bumped});
$$;`,
    `CREATE OR REPLACE FUNCTION ${onInsert}() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM ${bump}(${passed("NEW")}, 1, ${amounts("NEW", "")});
  RETURN NULL;
END;
$$;`,
    `CREATE OR REPLACE FUNCTION ${onDelete}() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM ${bump}(${passed("OLD")}, -1, ${amounts("OLD", "-")});
  RETURN NULL;
END;
$$;`,
    `CREATE OR REPLACE FUNCTION ${onUpdate}() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM ${bump}(${passed("OLD")}, -1, ${amounts("OLD", "-")});
  PERFORM ${bump}(${passed("NEW")}, 1, ${amounts("NEW", "")});
  RETURN NULL;
END;
$$;`,
    `DROP TRIGGER IF EXISTS ${onInsert} ON ${table};`,
    `DROP TRIGGER IF EXISTS ${onDelete} ON ${table};`,
    `DROP TRIGGER IF EXISTS ${onUpdate} ON ${table};`,
    `CREATE TRIGGER ${onInsert} AFTER INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION ${onInsert}();`,
    `CREATE TRIGGER ${onDelete} AFTER DELETE ON ${table} FOR EACH ROW EXECUTE FUNCTION ${onDelete}();`,
    `CREATE TRIGGER ${onUpdate} AFTER UPDATE OF ${[...keys, ...totals].join(", ")} ON ${table} FOR EACH ROW WHEN (${changed}) EXECUTE FUNCTION ${onUpdate}();`,
    "COMMIT;",
  ];
  const snapshot = [
    ...keys,
    "count(*)",
    ...totals.map((total) => `coalesce(sum(${total}), 0)`),
  ].join(", ");
  const backfill = [
    "BEGIN ISOLATION LEVEL REPEATABLE READ;",
    `DO $backfill$
BEGIN
  ${skipWithoutPending}
  DELETE FROM ${pending};
  INSERT INTO ${pending} (${columns})
    SELECT ${snapshot} FROM ${table} GROUP BY ${key};
  COMMENT ON TABLE ${pending} IS '${BACKFILLED}';
END
$backfill$;`,
    "COMMIT;",
  ];
  const switchOver = `DO $switch$
BEGIN
  ${skipWithoutPending}
  IF obj_description(to_regclass('${pending}'), 'pg_class') IS DISTINCT FROM '${BACKFILLED}' THEN
    RAISE EXCEPTION '${pending} holds no backfill: run the backfill step first';
  END IF;
  ${lock}
  UPDATE ${ct} SET ${counted.map((name) => `${name} = 0`).join(", ")};
  INSERT INTO ${ct} (${columns})
    SELECT ${[...keys, ...counted.map((name) => `sum(${name})`)].join(", ")} FROM ${pending} GROUP BY ${key}
    ON CONFLICT (${key}) DO UPDATE SET ${counted.map((name) => `${name} = EXCLUDED.${name}`).join(", ")};
  CREATE OR REPLACE FUNCTION ${signature} AS $bump$
  ${bumpAggregate}
$bump$;
  DROP TABLE ${pending};
END
$switch$;`;
  const subject = [
    `the rows by ${keys.join(" and ")}`,
    ...totals.map((total) => `the sum of ${total}`),
  ].join(", ");
  return [
    {
      note: `Aggregate table of ${subject}: install the triggers. They keep ${ct} current and also log each change to ${pending}. The table lock is taken first, so no write is half way through a trigger while the aggregate objects change, and is held only for this short step. The pending table starts empty, so a count taken before this step no longer stands: the switch waits for a new one.`,
      sql: install.join("\n"),
      transaction: true,
    },
    {
      note: `Count ${table} from one snapshot into ${pending}, with no table lock. Changes logged before the snapshot are in the count and are discarded; later ones stay beside it. Does nothing once ${pending} is gone.`,
      sql: backfill.join("\n"),
      transaction: true,
    },
    {
      note: `Replace ${ct} with the count plus the changes logged since, and switch the triggers to write there only. The table lock is held only for this. Does nothing once ${pending} is gone, and refuses to run before the count.`,
      sql: switchOver,
      transaction: true,
    },
  ];
}

function reorderSteps(def: PostgresGridDef): MigrationStep[] {
  const reorder = getReorderField(def);
  if (!reorder) {
    return [];
  }
  const table = identifier(def.table);
  const column = identifier(reorder.key);
  const key = identifier(resolveKeyField(def));
  const name = `${table}.${column}`;
  const present = shortenIdentifier(`${table}_${column}_present`);
  return [
    {
      note: `The reorder column ${name}: one numeric value per row, never shown, filtered or exported.`,
      sql: `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${column} numeric;`,
      transaction: false,
    },
    {
      note: `Refuse a ${name} of another type by name.`,
      sql: `DO $reorder$
DECLARE
  found text;
BEGIN
  SELECT format_type(atttypid, atttypmod) INTO found FROM pg_attribute
    WHERE attrelid = '${table}'::regclass AND attname = '${column}' AND NOT attisdropped;
  IF found IS DISTINCT FROM 'numeric' THEN
    RAISE EXCEPTION '${name} is %, not numeric: convert it once with ALTER TABLE ${table} ALTER COLUMN ${column} TYPE numeric', found;
  END IF;
END
$reorder$;`,
      transaction: false,
    },
    {
      note: `Number the rows of ${name} that have no value after the last one, in ${key} order. A new row takes the largest value plus one.`,
      sql: `UPDATE ${table} AS t SET ${column} = numbered.value FROM (
  SELECT ${key}, (SELECT coalesce(floor(max(${column})), 0) FROM ${table}) + row_number() OVER (ORDER BY ${key}) AS value
  FROM ${table} WHERE ${column} IS NULL
) numbered WHERE t.${key} = numbered.${key};`,
      transaction: false,
    },
    {
      note: `Hold every row of ${name} to a value: a check added unvalidated and then validated takes no lock that blocks writes, and lets SET NOT NULL skip its own scan. A new row must bring its value.`,
      sql: `DO $present$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '${table}'::regclass AND conname = '${present}') THEN
    ALTER TABLE ${table} ADD CONSTRAINT ${present} CHECK (${column} IS NOT NULL) NOT VALID;
  END IF;
END
$present$;
ALTER TABLE ${table} VALIDATE CONSTRAINT ${present};
ALTER TABLE ${table} ALTER COLUMN ${column} SET NOT NULL;`,
      transaction: false,
    },
  ];
}

function indexSteps(
  def: PostgresGridDef,
  options: MigrationOptions,
): MigrationStep[] {
  const indexes = listIndexDdl(def, options);
  const extension: MigrationStep[] = indexes.some(
    (index) => index.kind === "search" || index.kind === "text",
  )
    ? [
        {
          note: "The search and the text indexes are trigram indexes.",
          sql: "CREATE EXTENSION IF NOT EXISTS pg_trgm;",
          transaction: false,
        },
      ]
    : [];
  return [
    ...extension,
    ...indexes.flatMap((index) => [
      { note: index.note, sql: index.ddl, transaction: false },
      {
        note: `Mark ${index.name} as auto-created.`,
        sql: `COMMENT ON INDEX ${index.name} IS 'Auto-created.';`,
        transaction: false,
      },
    ]),
  ];
}

export function listGridMigrationSteps(
  def: PostgresGridDef,
  options: MigrationOptions = {},
): MigrationStep[] {
  return [
    ...reorderSteps(def),
    ...indexSteps(def, options),
    ...aggregateSteps(def),
  ];
}

function renderMigration(table: string, steps: MigrationStep[]): string {
  const lines = [
    `-- Generated from the ${table} grid def. One CREATE INDEX per declared index, then the aggregate table and its triggers. Safe to re-run, whole or from the step that failed.`,
    "-- Run each statement on its own, outside a transaction: an index is built CONCURRENTLY, and the aggregate steps open their own transactions.",
    ...steps.flatMap((step) => [`-- ${step.note}`, step.sql]),
  ];
  return `${lines.join("\n")}\n`;
}

export function generateGridMigration(
  def: PostgresGridDef,
  options: MigrationOptions = {},
): string {
  return renderMigration(def.table, listGridMigrationSteps(def, options));
}

function mergeSteps(steps: MigrationStep[]): MigrationStep[] {
  return steps.filter(
    (step, index) =>
      steps.findIndex((other) => other.sql === step.sql) === index,
  );
}

export function listTableMigrations(
  defs: PostgresGridDef[],
  options: MigrationOptions = {},
): TableMigration[] {
  const tables = [...new Set(defs.map((def) => def.table))];
  return tables.map((table) => {
    const own = defs.filter((def) => def.table === table);
    const steps = mergeSteps([
      ...own.flatMap(reorderSteps),
      ...own.flatMap((def) => indexSteps(def, options)),
      ...own.flatMap(aggregateSteps),
    ]);
    return { table, steps, sql: renderMigration(table, steps) };
  });
}

interface Declaration {
  owner: string;
  name: string;
  definition: string;
}

function listConflicts(noun: string, declarations: Declaration[]): string[] {
  const sent = new Map<string, string>();
  return declarations.flatMap(({ owner, name, definition }) => {
    const existing = sent.get(name);
    sent.set(name, definition);
    return existing !== undefined && existing !== definition
      ? [`${owner}: ${noun} ${name} is declared with two definitions`]
      : [];
  });
}

export function validateGridDefs(defs: PostgresGridDef[]): string[] {
  const ids = defs.map((def) => def.id);
  return [
    ...defs.flatMap((def) =>
      validateGridDef(def).map((problem) => `${def.id}: ${problem}`),
    ),
    ...listConflicts(
      "index",
      defs.flatMap((def) =>
        listIndexDdl(def).map((index) => ({
          owner: def.id,
          name: index.name,
          definition: index.ddl,
        })),
      ),
    ),
    ...listConflicts(
      "aggregate table",
      defs.flatMap((def) =>
        aggregateSteps(def)
          .slice(0, 1)
          .map((install) => ({
            owner: def.id,
            name: def.aggregateTable ?? "",
            definition: install.sql,
          })),
      ),
    ),
    ...[...new Set(ids.filter((id, at) => ids.indexOf(id) !== at))].map(
      (id) => `${id}: the id is used by more than one def`,
    ),
  ];
}

interface ParsedIndex {
  method: string;
  body: string;
  partial: boolean;
}

function parseIndexDef(indexdef: string): ParsedIndex | null {
  const at = indexdef.indexOf(" WHERE ");
  const head = at < 0 ? indexdef : indexdef.slice(0, at);
  const match = /USING (\w+) \((.*)\)$/.exec(head);
  if (!match) {
    return null;
  }
  return { method: match[1], body: match[2], partial: at >= 0 };
}

function answers(index: IndexDdl, row: PgIndexRow): boolean {
  const parsed = parseIndexDef(row.indexdef);
  if (!parsed || parsed.method !== index.method || row.valid === false) {
    return false;
  }
  if (parsed.partial) {
    return false;
  }
  if (index.kind === "text") {
    return parsed.body === `${index.columns[0]} ${TRGM_OPS}`;
  }
  if (index.kind === "array") {
    return (
      parsed.body === index.columns[0] ||
      parsed.body === `${index.columns[0]} array_ops`
    );
  }
  if (index.kind === "search") {
    const names = (parsed.body.match(/[a-z_][a-z0-9_]*/g) ?? []).filter(
      (name) => index.columns.includes(name),
    );
    return (
      parsed.body.endsWith(TRGM_OPS) &&
      names.join(",") === index.columns.join(",")
    );
  }
  const columns = parsed.body.split(",").map((part) => part.trim());
  return (
    columns.length === index.columns.length &&
    index.columns.every((column, position) => columns[position] === column)
  );
}

export function listMissingIndexes(
  def: PostgresGridDef,
  rows: PgIndexRow[],
): IndexDdl[] {
  return listIndexDdl(def).filter(
    (index) => !rows.some((row) => answers(index, row)),
  );
}
