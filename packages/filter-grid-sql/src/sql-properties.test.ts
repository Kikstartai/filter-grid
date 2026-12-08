import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import {
  BUILT_IN_PERIODS,
  FILTER_MAX,
  getField,
  getFilterValueType,
  listCountedFacetFields,
  listFixedValues,
  listGridCapabilities,
  normalizeQuery,
  resolveFilterType,
  SEARCH_MAX_LENGTH,
  SEARCH_MIN_LENGTH,
  SORT_MAX,
  TEXT_MAX_LENGTH,
  toLiteralQuery,
  toNextCursor,
  type BaseFieldDef,
  type Filter,
  type FilterOp,
  type GridRow,
  type GridValue,
  type QueryState,
} from "@kikstart/filter-grid";

import { TEST_DEF } from "./sql-def.fixture.ts";
import {
  buildCountSql,
  buildFacetSql,
  buildGroupSql,
  buildPageSql,
  buildTotalSql,
  type SqlQuery,
  type SqlValue,
} from "./sql.ts";

const CAPABILITIES = listGridCapabilities(TEST_DEF);

const NASTY = [
  "'",
  "''",
  '"',
  "\\",
  "%",
  "_",
  ";",
  "--",
  "/*",
  "$1",
  ",",
  ".",
  "(",
  ")",
  ":",
  " ",
  "*",
  "Å",
  "😀",
  "ß",
  "‮",
  "a",
  "Z",
  "7",
];

const unit = fc.oneof(
  fc.constantFrom(...NASTY),
  fc.string({ unit: "binary", minLength: 1, maxLength: 1 }),
);

const arbitraryText = fc.string({ unit, maxLength: 16 });

const arbitraryTextValue = arbitraryText.filter((value) => {
  const length = value.trim().length;
  return length > 0 && length <= TEXT_MAX_LENGTH;
});

const arbitraryInstant = fc
  .date({
    min: new Date("1000-01-01T00:00:00Z"),
    max: new Date("9999-12-31T23:59:59Z"),
    noInvalidDate: true,
  })
  .map((date) => date.toISOString());

function requireField(key: string): BaseFieldDef {
  const field = getField(TEST_DEF, key);
  if (!field) {
    throw new Error(key);
  }
  return field;
}

function arbitraryOperand(field: BaseFieldDef): fc.Arbitrary<string> {
  if (resolveFilterType(field) === "text") {
    return arbitraryTextValue;
  }
  if (field.type === "datetime") {
    return fc.oneof(
      arbitraryInstant,
      arbitraryInstant.map((value) => value.slice(0, 10)),
    );
  }
  return fc.integer().map(String);
}

function arbitraryChoices(field: BaseFieldDef): fc.Arbitrary<string[]> {
  const fixed = listFixedValues(field);
  if (fixed) {
    return fc.subarray(fixed, { minLength: 1 });
  }
  return fc.uniqueArray(fc.uuid(), { minLength: 1, maxLength: 3 });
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
            values: blank && field.nullable ? [...values, null] : values,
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

const arbitraryFilter = fc.oneof(
  ...Object.entries(CAPABILITIES.filterOps).flatMap(([key, ops]) =>
    ops.map((op) => arbitraryFilterOf(requireField(key), op)),
  ),
);

function filterIdentity(filter: Filter): string {
  const shape = getFilterValueType(filter.op);
  return shape === "list" || shape === "blank"
    ? `${filter.field}:${filter.op}`
    : JSON.stringify(filter);
}

const arbitrarySearch = fc
  .string({ unit, minLength: SEARCH_MIN_LENGTH, maxLength: SEARCH_MAX_LENGTH })
  .filter((value) => {
    const length = value.trim().length;
    return length >= SEARCH_MIN_LENGTH && length <= SEARCH_MAX_LENGTH;
  });

const arbitraryQuery: fc.Arbitrary<QueryState> = fc
  .record({
    filters: fc.uniqueArray(arbitraryFilter, {
      maxLength: FILTER_MAX,
      selector: filterIdentity,
    }),
    combine: fc.constantFrom("and" as const, "or" as const),
    search: fc.option(arbitrarySearch),
    sort: fc.uniqueArray(
      fc.record({
        field: fc.constantFrom(...CAPABILITIES.sortFields),
        direction: fc.constantFrom("asc" as const, "desc" as const),
      }),
      { minLength: 1, maxLength: SORT_MAX, selector: (sort) => sort.field },
    ),
    group: fc.shuffledSubarray(CAPABILITIES.groupFields, { maxLength: 2 }),
    cursor: fc.constant(null),
  })
  .filter((query) => normalizeQuery(TEST_DEF, CAPABILITIES, query) === query);

// Postgres text cannot hold NUL, so no row read back from it carries one.
const arbitraryRowText = arbitraryText.filter(
  (value) => !value.includes("\u0000"),
);

function arbitraryCell(field: BaseFieldDef): fc.Arbitrary<GridValue> {
  const fixed = listFixedValues(field);
  if (fixed) {
    return fc.constantFrom(...fixed);
  }
  switch (field.type) {
    case "id":
      return fc.uuid();
    case "integer":
    case "money":
      return fc.integer();
    case "datetime":
      return arbitraryInstant;
    default:
      return field.nullable ? fc.option(arbitraryRowText) : arbitraryRowText;
  }
}

const arbitraryRow = fc.record(
  Object.fromEntries(
    TEST_DEF.fields.map((field) => [field.key, arbitraryCell(field)]),
  ),
) as fc.Arbitrary<GridRow>;

interface Paged {
  query: QueryState;
  row: GridRow;
  facet: string;
}

const arbitraryPaged: fc.Arbitrary<Paged> = fc.record({
  query: arbitraryQuery,
  row: arbitraryRow,
  facet: fc.constantFrom(
    ...listCountedFacetFields(TEST_DEF).map((field) => field.key),
  ),
});

function listStatements({ query, row, facet }: Paged): SqlQuery[] {
  const literal = toLiteralQuery(TEST_DEF, query, null);
  const next = { ...literal, cursor: toNextCursor(TEST_DEF, literal, row) };
  return [
    buildPageSql(TEST_DEF, literal, 10),
    buildPageSql(TEST_DEF, next, 10),
    buildCountSql(TEST_DEF, literal),
    buildTotalSql(TEST_DEF, literal),
    buildFacetSql(TEST_DEF, literal, facet),
    ...(literal.group.length > 0 ? [buildGroupSql(TEST_DEF, literal)] : []),
  ];
}

interface Scanned {
  code: string;
  literals: string[];
  names: string[];
}

function readQuoted(text: string, start: number, mark: string): number {
  let at = start + 1;
  while (at < text.length) {
    if (text[at] === mark && text[at + 1] === mark) {
      at += 2;
    } else if (text[at] === mark) {
      return at;
    } else {
      at++;
    }
  }
  throw new Error(`unterminated ${mark} at ${start} in ${text}`);
}

// Single-quoted literals and double-quoted names are lifted out, so what stays is the statement's own code.
function scan(text: string): Scanned {
  const literals: string[] = [];
  const names: string[] = [];
  let code = "";
  let at = 0;
  while (at < text.length) {
    const char = text[at];
    if (char === "'" || char === '"') {
      const end = readQuoted(text, at, char);
      (char === "'" ? literals : names).push(text.slice(at, end + 1));
      code += char === "'" ? " QLITERAL " : " QNAME ";
      at = end + 1;
    } else {
      code += char;
      at++;
    }
  }
  return { code, literals, names };
}

const LITERALS = new Set([
  "''",
  "'UTC'",
  `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`,
  "'YYYY-MM-DD'",
]);

const NAMES = new Set([`"${TEST_DEF.relation}"`]);

const WORDS = new Set([
  ...TEST_DEF.fields.map((field) => field.key),
  ...TEST_DEF.fields.map((field) => `${field.key}_sum`),
  "t",
  "QLITERAL",
  "QNAME",
  "SELECT",
  "FROM",
  "WHERE",
  "AND",
  "OR",
  "NOT",
  "IS",
  "NULL",
  "ORDER",
  "BY",
  "ASC",
  "DESC",
  "NULLS",
  "FIRST",
  "LAST",
  "LIMIT",
  "OFFSET",
  "AS",
  "COLLATE",
  "pg_c_utf8",
  "ILIKE",
  "ANY",
  "ALL",
  "TRUE",
  "FALSE",
  "GROUP",
  "count",
  "sum",
  "coalesce",
  "min",
  "to_char",
  "AT",
  "TIME",
  "ZONE",
  "NULLIF",
  "float8",
  "uuid",
  "text",
  "bigint",
  "timestamptz",
  "value",
  "label",
]);

function isBalanced(code: string): boolean {
  let depth = 0;
  for (const char of code) {
    if (char === "(") {
      depth++;
    } else if (char === ")") {
      depth--;
    }
    if (depth < 0) {
      return false;
    }
  }
  return depth === 0;
}

const EMPTY_FRAGMENTS = [
  /\bWHERE\s*($|\)|ORDER\b|GROUP\b|LIMIT\b|AND\b|OR\b)/,
  /\b(AND|OR)\s*($|\)|AND\b|OR\b|ORDER\b|GROUP\b|LIMIT\b)/,
  /\(\s*(AND|OR)\b/,
  /\(\s*\)/,
  /,\s*\)/,
  /\(\s*,/,
  /,\s*,/,
];

function listPlaceholders(code: string): number[] {
  return [...code.matchAll(/\$(\d+)/g)].map((match) => Number(match[1]));
}

// A number in the code is a page size, the OFFSET 0 fence or the zero a sum falls back to, never a value.
function listStrayNumbers(code: string): string[] {
  return [
    ...code
      .replace(/\$\d+/g, " ")
      .replace(/\b(LIMIT|OFFSET) \d+/g, " ")
      .replace(/, 0\)/g, ")")
      .matchAll(/(?<![\w$])\d+(?!\w)/g),
  ].map((match) => match[0]);
}

function listWords(code: string): string[] {
  return [...code.replace(/\$\d+/g, " ").matchAll(/[A-Za-z_]\w*/g)].map(
    (match) => match[0],
  );
}

function isParameter(value: SqlValue): boolean {
  return (
    value === null ||
    typeof value === "string" ||
    (Array.isArray(value) &&
      value.every((item) => item === null || typeof item === "string"))
  );
}

describe("every statement the SQL source prints for a random query", () => {
  test("is well formed: balanced parentheses and no empty WHERE, AND or OR fragment", () => {
    fc.assert(
      fc.property(arbitraryPaged, (paged) => {
        for (const statement of listStatements(paged)) {
          const { code } = scan(statement.text);
          expect(isBalanced(code)).toBe(true);
          for (const fragment of EMPTY_FRAGMENTS) {
            expect(code).not.toMatch(fragment);
          }
        }
      }),
    );
  });

  test("numbers its placeholders $1 to $n, one for each parameter, and uses every parameter", () => {
    fc.assert(
      fc.property(arbitraryPaged, (paged) => {
        for (const statement of listStatements(paged)) {
          const used = new Set(listPlaceholders(scan(statement.text).code));
          const expected = statement.values.map((_, at) => at + 1);
          expect([...used].sort((a, b) => a - b)).toEqual(expected);
          expect(statement.values.every(isParameter)).toBe(true);
        }
      }),
    );
  });

  test("never writes a value inline: its only literals, names, words and numbers are the printer's own", () => {
    fc.assert(
      fc.property(arbitraryPaged, (paged) => {
        for (const statement of listStatements(paged)) {
          const { code, literals, names } = scan(statement.text);
          expect(literals.filter((literal) => !LITERALS.has(literal))).toEqual(
            [],
          );
          expect(names.filter((name) => !NAMES.has(name))).toEqual([]);
          expect(listWords(code).filter((word) => !WORDS.has(word))).toEqual(
            [],
          );
          expect(listStrayNumbers(code)).toEqual([]);
          expect(code).toMatch(/^[\w\s$.,()*=<>:&@[\]]*$/);
        }
      }),
    );
  });

  test("carries every value it was given as a parameter, byte for byte", () => {
    fc.assert(
      fc.property(arbitraryPaged, (paged) => {
        const [first, next] = listStatements(paged);
        const literal = toLiteralQuery(TEST_DEF, paged.query, null);
        const carried = new Set(
          [...first.values, ...next.values].flatMap((value) =>
            Array.isArray(value) ? value : [value],
          ),
        );
        for (const filter of literal.filters) {
          if ("values" in filter) {
            for (const value of filter.values) {
              expect(value === null || carried.has(value)).toBe(true);
            }
          }
          const exact =
            "value" in filter &&
            (filter.op === "eq" || filter.op === "neq") &&
            requireField(filter.field).type === "text";
          if (exact) {
            expect(carried.has(filter.value.trim())).toBe(true);
          }
        }
        if (paged.row.name !== "" && literal.sort[0].field === "name") {
          expect(carried.has(paged.row.name as string)).toBe(true);
        }
      }),
    );
  });
});
