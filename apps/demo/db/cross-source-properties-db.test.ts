import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import fc from "fast-check";
import type { Pool } from "pg";

import {
  createGridSource,
  BUILT_IN_PERIODS,
  FILTER_MAX,
  getField,
  getFilterValueType,
  listFixedValues,
  normalizeQuery,
  resolveFilterType,
  SEARCH_MAX_LENGTH,
  SEARCH_MIN_LENGTH,
  TEXT_MAX_LENGTH,
  type BaseFieldDef,
  type DataSource,
  type Filter,
  type FilterOp,
  type GridRow,
  type QueryState,
} from "@kikstart/filter-grid";
import {
  CONFORMANCE_DEF,
  CONFORMANCE_ROWS,
  CONFORMANCE_TIME_ZONE,
} from "../src/lib/grid-conformance";
import { createMemorySource } from "@kikstart/filter-grid/memory";
import type { GridPagination } from "../src/lib/grid-query";
import {
  sqlCount,
  sqlGroups,
  sqlLaneCounts,
  sqlLanes,
  sqlOptions,
  sqlPaginate,
  sqlRow,
  sqlTotals,
  type SqlExecutor,
  type SqlGridDef,
} from "../src/lib/grid-sql";

import { createPgExecutor } from "../src/lib/pg";
import { createDemoPool } from "../src/lib/pg-executor";
import {
  CONFORMANCE_COLUMNS,
  listConformanceInserts,
} from "./conformance-rows";

const RELATION = "fg_cross_source";
const PAGE_SIZE = 3;
const NUM_RUNS = Number(process.env.FC_RUNS) || 50;
const SEED = Number(process.env.FC_SEED) || 20261207;

const DEF: SqlGridDef = { ...CONFORMANCE_DEF, relation: RELATION };
const PAGINATION: GridPagination = {
  grid: CONFORMANCE_DEF,
  relation: RELATION,
};

// The rows are read as the SQL source reads them, so the two sources start from the same values.
const READ_ALL = `SELECT id::float8 AS id, name, note, status, tag, qty::float8 AS qty, amount::float8 AS amount, to_char(day, 'YYYY-MM-DD') AS day, to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at, labels, ref, weight::float8 AS weight, rank::float8 AS rank FROM ${RELATION}`;

let pool: Pool;
let execute: SqlExecutor;
let sql: DataSource;
let memory: DataSource;
let statements = 0;

beforeAll(async () => {
  pool = createDemoPool(process.env.FILTER_GRID_DATABASE_URL);
  pool.options.max = 1;
  pool.options.idleTimeoutMillis = 0;
  const executor = createPgExecutor(pool);
  execute = (query, signal) => {
    statements++;
    return executor(query, signal);
  };
  await execute({
    text: `CREATE TEMPORARY TABLE ${RELATION} (${CONFORMANCE_COLUMNS.join(", ")})`,
    values: [],
  });
  for (const insert of listConformanceInserts(RELATION)) {
    await execute(insert);
  }
  const rows = await execute<GridRow>({ text: READ_ALL, values: [] });
  sql = createGridSource(
    DEF,
    {
      rows: (request, signal) =>
        sqlPaginate(execute, PAGINATION, request, signal),
      row: (key, signal) => sqlRow(execute, PAGINATION, key, signal),
      count: (query, signal) => sqlCount(execute, PAGINATION, query, signal),
      laneCounts: (request, signal) =>
        sqlLaneCounts(execute, PAGINATION, request, signal),
      laneRows: (request, signal) =>
        sqlLanes(execute, PAGINATION, request, signal),
      totals: (query, signal) => sqlTotals(execute, PAGINATION, query, signal),
      options: (field, search, signal) =>
        sqlOptions(execute, PAGINATION, field, search, signal),
      groups: (query, signal) => sqlGroups(execute, PAGINATION, query, signal),
    },
    { timeZone: CONFORMANCE_TIME_ZONE },
  );
  memory = createGridSource(DEF, createMemorySource(DEF, rows), {
    holdsAllRows: true,
    timeZone: CONFORMANCE_TIME_ZONE,
  });
}, 60_000);

afterAll(async () => {
  await pool.end();
});

const NASTY = ["'", '"', "\\", "%", "_", ";", ",", "(", ")", "*", " ", "Å"];

function listRowTexts(key: string): string[] {
  return CONFORMANCE_ROWS.map((row) => row[key]).filter(
    (value): value is string => typeof value === "string",
  );
}

const TEXTS = [...listRowTexts("name"), ...listRowTexts("note")];

const arbitraryRowPiece = fc
  .tuple(fc.constantFrom(...TEXTS), fc.nat(), fc.nat())
  .map(([text, start, length]) =>
    [...text].slice(start % 8, (start % 8) + 1 + (length % 6)).join(""),
  );

const arbitraryPiece = fc.oneof(
  arbitraryRowPiece,
  fc.constantFrom(...NASTY),
  fc.string({ maxLength: 3 }),
);

const arbitraryText = fc.oneof(
  { arbitrary: arbitraryRowPiece, weight: 3 },
  {
    arbitrary: fc
      .array(arbitraryPiece, { minLength: 1, maxLength: 3 })
      .map((pieces) => pieces.join("")),
    weight: 1,
  },
);

const arbitraryTextValue = arbitraryText.filter((value) => {
  const length = value.trim().length;
  return length > 0 && length <= TEXT_MAX_LENGTH;
});

function listRowNumbers(key: string): number[] {
  return CONFORMANCE_ROWS.map((row) => row[key]).filter(
    (value): value is number => typeof value === "number",
  );
}

function arbitraryNumber(key: string): fc.Arbitrary<string> {
  return fc
    .tuple(
      fc.constantFrom(...listRowNumbers(key)),
      fc.integer({ min: -2, max: 2 }),
    )
    .map(([value, step]) => String(value + step));
}

function shiftDay(day: string, days: number): string {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

const arbitraryDay = fc
  .tuple(
    fc.constantFrom(...listRowTexts("day")),
    fc.integer({ min: -2, max: 2 }),
  )
  .map(([day, step]) => shiftDay(day, step));

const arbitraryInstant = fc
  .tuple(
    fc.constantFrom(...listRowTexts("at")),
    fc.constantFrom(-3_600_000, -1, 0, 1, 3_600_000),
  )
  .map(([at, step]) => new Date(Date.parse(at) + step).toISOString());

function requireField(key: string): BaseFieldDef {
  const field = getField(DEF, key);
  if (!field) {
    throw new Error(key);
  }
  return field;
}

function arbitraryOperand(field: BaseFieldDef): fc.Arbitrary<string> {
  switch (resolveFilterType(field)) {
    case "text":
      return arbitraryTextValue;
    case "date":
      return field.type === "date"
        ? arbitraryDay
        : fc.oneof(arbitraryInstant, arbitraryDay);
    default:
      return arbitraryNumber(field.key);
  }
}

function arbitraryChoices(field: BaseFieldDef): fc.Arbitrary<string[]> {
  const fixed = listFixedValues(field);
  if (fixed) {
    return fc.subarray(fixed, { minLength: 1 });
  }
  return fc.subarray(listRowTexts(field.key), { minLength: 1, maxLength: 3 });
}

function arbitraryFilterOf(
  field: BaseFieldDef,
  op: FilterOp,
): fc.Arbitrary<Filter> {
  const { key } = field;
  switch (getFilterValueType(op)) {
    case "value":
      return arbitraryOperand(field).map(
        (value) => ({ field: key, op, value }) as Filter,
      );
    case "between":
      return fc
        .tuple(arbitraryOperand(field), arbitraryOperand(field))
        .map(([min, max]) => ({ field: key, op, min, max }) as Filter);
    case "list":
      return fc.tuple(arbitraryChoices(field), fc.boolean()).map(
        ([values, blank]) =>
          ({
            field: key,
            op,
            values:
              blank && field.nullable && op !== "all_of"
                ? [...values, null]
                : values,
          }) as Filter,
      );
    case "period":
      return fc
        .constantFrom(...BUILT_IN_PERIODS)
        .map((period) => ({ field: key, op: "in_period", period }) as Filter);
    case "blank":
      return fc.constant({ field: key, op } as Filter);
  }
}

function filterIdentity(filter: Filter): string {
  const shape = getFilterValueType(filter.op);
  return shape === "list" || shape === "blank"
    ? `${filter.field}:${filter.op}`
    : JSON.stringify(filter);
}

function arbitraryQuery(source: DataSource): fc.Arbitrary<QueryState> {
  const { filterOps, sortFields } = source.capabilities;
  const arbitraryFilter = fc.oneof(
    ...Object.entries(filterOps).flatMap(([key, ops]) =>
      ops.map((op) => arbitraryFilterOf(requireField(key), op)),
    ),
  );
  return fc
    .record({
      filters: fc.uniqueArray(arbitraryFilter, {
        maxLength: Math.min(FILTER_MAX, 2),
        selector: filterIdentity,
      }),
      combine: fc.constantFrom("and" as const, "or" as const),
      search: fc.oneof(
        { arbitrary: fc.constant(null), weight: 3 },
        {
          arbitrary: arbitraryText.filter((value) => {
            const length = value.trim().length;
            return length >= SEARCH_MIN_LENGTH && length <= SEARCH_MAX_LENGTH;
          }),
          weight: 1,
        },
      ),
      sort: fc.uniqueArray(
        fc.record({
          field: fc.constantFrom(...sortFields),
          direction: fc.constantFrom("asc" as const, "desc" as const),
        }),
        { minLength: 1, selector: (sort) => sort.field },
      ),
      group: fc.constant<string[]>([]),
      cursor: fc.constant(null),
    })
    .filter(
      (query) =>
        normalizeQuery(DEF, source.capabilities, query) === query &&
        normalizeQuery(DEF, memory.capabilities, query) === query,
    );
}

interface Answer {
  pages: GridRow[][];
  count: number;
}

// One page, the page its cursor points to, and the count: at most three requests for each query.
async function readAnswer(
  source: DataSource,
  query: QueryState,
): Promise<Answer> {
  const signal = new AbortController().signal;
  const first = await source.fetchPage(query, PAGE_SIZE, signal);
  const pages = [first.rows];
  if (first.nextCursor !== null) {
    const next = await source.fetchPage(
      { ...query, cursor: first.nextCursor },
      PAGE_SIZE,
      signal,
    );
    pages.push(next.rows);
  }
  return { pages, count: await source.fetchCount(query, signal) };
}

describe("the SQL source answers a random query as the memory source does", () => {
  test(`the same rows in the same order on both pages, and the same count (seed ${SEED}, ${NUM_RUNS} runs)`, async () => {
    await fc.assert(
      fc.asyncProperty(arbitraryQuery(sql), async (query) => {
        const before = statements;
        const expected = await readAnswer(memory, query);
        expect(await readAnswer(sql, query)).toEqual(expected);
        expect(statements - before).toBeLessThanOrEqual(3);
      }),
      { numRuns: NUM_RUNS, seed: SEED },
    );
  }, 600_000);
});
