import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import {
  BUILT_IN_PERIODS,
  FILTER_MAX,
  getField,
  getFilterValueType,
  isProblem,
  listFixedValues,
  listGridCapabilities,
  normalizeQuery,
  resolveFilterType,
  SEARCH_MAX_LENGTH,
  SEARCH_MIN_LENGTH,
  SourceError,
  TEXT_MAX_LENGTH,
  toLiteralQuery,
  type BaseFieldDef,
  type Condition,
  type Filter,
  type FilterOp,
  type GridRow,
  type GridValue,
  type QueryState,
  buildCountQuery,
  buildRowsQuery,
} from "@kikstart/filter-grid";
import {
  buildKeysetCondition,
  escapeLike,
  type ReadCondition,
} from "@/lib/grid-query";
import { CONFORMANCE_DEF } from "@/lib/grid-conformance";

import { selectColumns } from "./postgrest";
import type {
  PostgrestClient,
  PostgrestFilterBuilder,
} from "./data-api-client";
import { dataApiRows } from "./data-api-reads";

const DEF = CONFORMANCE_DEF;
const RANK = DEF.reorderField as string;
const TABLE = "conformance";
const PAGE_SIZE = 3;
const CAPABILITIES = listGridCapabilities(DEF);
const signal = new AbortController().signal;

const RESERVED = [",", ".", "(", ")", '"', "\\", ":", " ", "*", "{", "}"];

const unit = fc.oneof(
  fc.constantFrom(...RESERVED, "%", "_", "'", "Å", "😀", "a", "Z", "7"),
  fc.string({ unit: "binary", minLength: 1, maxLength: 1 }),
);

const arbitraryText = fc.string({ unit, maxLength: 16 });

const arbitraryRowText = arbitraryText.filter(
  (value) => !value.includes("\u0000"),
);

const arbitraryInstant = fc
  .date({
    min: new Date("1000-01-01T00:00:00Z"),
    max: new Date("9999-12-31T23:59:59Z"),
    noInvalidDate: true,
  })
  .map((date) => date.toISOString());

const arbitraryDay = arbitraryInstant.map((value) => value.slice(0, 10));

function requireField(key: string): BaseFieldDef {
  const field = getField(DEF, key);
  if (!field) {
    throw new Error(key);
  }
  return field;
}

function arbitraryOperand(field: BaseFieldDef): fc.Arbitrary<string> {
  if (resolveFilterType(field) === "text") {
    return arbitraryText.filter((value) => {
      const length = value.trim().length;
      return length > 0 && length <= TEXT_MAX_LENGTH;
    });
  }
  if (field.type === "date") {
    return arbitraryDay;
  }
  if (field.type === "datetime") {
    return fc.oneof(arbitraryInstant, arbitraryDay);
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

const arbitraryQuery: fc.Arbitrary<QueryState> = fc
  .record({
    filters: fc.uniqueArray(arbitraryFilter, {
      maxLength: FILTER_MAX,
      selector: filterIdentity,
    }),
    combine: fc.constantFrom("and" as const, "or" as const),
    search: fc.option(
      fc
        .string({
          unit,
          minLength: SEARCH_MIN_LENGTH,
          maxLength: SEARCH_MAX_LENGTH,
        })
        .filter((value) => value.trim().length >= SEARCH_MIN_LENGTH),
    ),
    sort: fc.uniqueArray(
      fc.record({
        field: fc.constantFrom(...CAPABILITIES.sortFields),
        direction: fc.constantFrom("asc" as const, "desc" as const),
      }),
      { minLength: 1, selector: (sort) => sort.field },
    ),
    group: fc.constant<string[]>([]),
    cursor: fc.constant(null),
  })
  .filter((query) => normalizeQuery(DEF, CAPABILITIES, query) === query)
  .map((query) => toLiteralQuery(DEF, query, null));

function arbitraryCell(field: BaseFieldDef): fc.Arbitrary<GridValue> {
  const cell = arbitraryRowCell(field);
  return field.nullable ? fc.option(cell) : cell;
}

function arbitraryRowCell(field: BaseFieldDef): fc.Arbitrary<GridValue> {
  if (field.type === "array") {
    return fc.subarray(listFixedValues(field) ?? []);
  }
  const fixed = listFixedValues(field);
  if (fixed) {
    return fc.constantFrom(...fixed);
  }
  switch (field.type) {
    case "id":
      return fc.uuid();
    case "integer":
    case "money":
    case "decimal":
      return fc.integer();
    case "date":
      return arbitraryDay;
    case "datetime":
      return arbitraryInstant;
    default:
      return arbitraryRowText;
  }
}

const arbitraryRows: fc.Arbitrary<GridRow[]> = fc.array(
  fc.record({
    ...Object.fromEntries(
      DEF.fields.map((field) => [field.key, arbitraryCell(field)]),
    ),
    [RANK]: fc.integer(),
  }) as fc.Arbitrary<GridRow>,
  { minLength: PAGE_SIZE + 1, maxLength: PAGE_SIZE + 1 },
);

interface Request {
  table: string;
  select?: string;
  options?: unknown;
  or: string[];
  order: string[];
  limit: number[];
}

function createRecordingClient(rows: GridRow[]) {
  const requests: Request[] = [];
  const builder = (request: Request): PostgrestFilterBuilder<GridRow[]> => {
    const self: PostgrestFilterBuilder<GridRow[]> = {
      or: (filters) => {
        request.or.push(filters);
        return self;
      },
      filter: () => {
        throw new Error("a read sends its filters as one logic tree");
      },
      order: (column, options) => {
        request.order.push(column);
        expect(typeof options?.ascending).toBe("boolean");
        return self;
      },
      limit: (count) => {
        request.limit.push(count);
        return self;
      },
      abortSignal: () => self,
      select: () => self,
      then: (resolve, reject) =>
        Promise.resolve({ data: rows, error: null, count: rows.length }).then(
          resolve,
          reject,
        ),
    };
    return self;
  };
  const client: PostgrestClient = {
    from: (table) => ({
      select: (select, options) => {
        const request: Request = {
          table,
          select,
          options,
          or: [],
          order: [],
          limit: [],
        };
        requests.push(request);
        return builder(request);
      },
      update: () => {
        throw new Error("a read never writes");
      },
    }),
    rpc: () => {
      throw new Error("a read calls no function");
    },
  };
  return { client, requests };
}

type Operand =
  | { type: "quoted"; value: string }
  | { type: "list"; values: string[] }
  | { type: "array"; values: string[] }
  | { type: "word"; word: string };

type Term =
  | { type: "logic"; negated: boolean; op: string; terms: Term[] }
  | {
      type: "leaf";
      column: string;
      negated: boolean;
      op: string;
      operand: Operand;
    };

class Reader {
  at = 0;

  constructor(readonly text: string) {}

  fail(expected: string): never {
    throw new Error(
      `expected ${expected} at ${this.at} in ${JSON.stringify(this.text)}`,
    );
  }

  take(token: string): boolean {
    if (this.text.startsWith(token, this.at)) {
      this.at += token.length;
      return true;
    }
    return false;
  }

  expect(token: string): void {
    if (!this.take(token)) {
      this.fail(JSON.stringify(token));
    }
  }

  match(pattern: RegExp): string {
    const sticky = new RegExp(pattern.source, "y");
    sticky.lastIndex = this.at;
    const found = sticky.exec(this.text);
    if (!found) {
      this.fail(String(pattern));
    }
    this.at += found[0].length;
    return found[0];
  }
}

// A value is a double-quoted string in which only a backslash escapes, the next character standing for itself.
function readQuoted(reader: Reader): string {
  reader.expect('"');
  let value = "";
  while (reader.at < reader.text.length) {
    const char = reader.text[reader.at];
    if (char === "\\") {
      if (reader.at + 1 >= reader.text.length) {
        reader.fail("an escaped character");
      }
      value += reader.text[reader.at + 1];
      reader.at += 2;
    } else if (char === '"') {
      reader.at++;
      return value;
    } else {
      value += char;
      reader.at++;
    }
  }
  return reader.fail('a closing "');
}

function readQuotedList(reader: Reader, open: string, close: string): string[] {
  reader.expect(open);
  const values = [readQuoted(reader)];
  while (reader.take(",")) {
    values.push(readQuoted(reader));
  }
  reader.expect(close);
  return values;
}

function readOperand(reader: Reader, op: string): Operand {
  if (op === "is") {
    return { type: "word", word: reader.match(/null/) };
  }
  if (op === "in") {
    return { type: "list", values: readQuotedList(reader, "(", ")") };
  }
  if (op === "ov" || op === "cs") {
    return { type: "array", values: readQuotedList(reader, "{", "}") };
  }
  if (reader.take("{}")) {
    return { type: "word", word: "{}" };
  }
  return { type: "quoted", value: readQuoted(reader) };
}

function readTerm(reader: Reader): Term {
  const negated = reader.take("not.");
  for (const op of ["and", "or"]) {
    if (reader.take(`${op}(`)) {
      const terms = [readTerm(reader)];
      while (reader.take(",")) {
        terms.push(readTerm(reader));
      }
      reader.expect(")");
      return { type: "logic", negated, op, terms };
    }
  }
  if (negated) {
    reader.fail("and( or or( after not.");
  }
  const column = reader.match(/[a-z_][a-z0-9_]*/);
  reader.expect(".");
  const leafNegated = reader.take("not.");
  const op = reader.match(/eq|neq|gte|gt|lte|lt|is|in|ov|cs|ilike/);
  reader.expect(".");
  return {
    type: "leaf",
    column,
    negated: leafNegated,
    op,
    operand: readOperand(reader, op),
  };
}

function parseLogicTree(text: string): Term {
  const reader = new Reader(text);
  const term = readTerm(reader);
  if (reader.at !== text.length) {
    reader.fail("the end");
  }
  return term;
}

function quote(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function printOperand(operand: Operand): string {
  switch (operand.type) {
    case "quoted":
      return quote(operand.value);
    case "list":
      return `(${operand.values.map(quote).join(",")})`;
    case "array":
      return `{${operand.values.map(quote).join(",")}}`;
    case "word":
      return operand.word;
  }
}

function printTerm(term: Term): string {
  const not = term.negated ? "not." : "";
  if (term.type === "logic") {
    return `${not}${term.op}(${term.terms.map(printTerm).join(",")})`;
  }
  return `${term.column}.${not}${term.op}.${printOperand(term.operand)}`;
}

function listTermValues(term: Term): string[] {
  if (term.type === "logic") {
    return term.terms.flatMap(listTermValues);
  }
  switch (term.operand.type) {
    case "quoted":
      return [term.operand.value];
    case "list":
    case "array":
      return term.operand.values;
    case "word":
      return [];
  }
}

function listTermColumns(term: Term): string[] {
  return term.type === "logic"
    ? term.terms.flatMap(listTermColumns)
    : [term.column];
}

// What each leaf of core's condition should carry as its operand, a text match as the pattern PostgREST reads.
function listConditionValues(condition: ReadCondition | null): string[] {
  if (condition === null) {
    return [];
  }
  switch (condition.type) {
    case "and":
    case "or":
      return condition.conditions.flatMap(listConditionValues);
    case "not":
      return listConditionValues(condition.condition);
    case "compare":
      return [condition.value];
    case "row":
      return condition.values;
    case "in":
    case "has_any":
    case "has_all":
      return condition.values;
    case "text":
      return [
        `${condition.before ? "*" : ""}${escapeLike(condition.value)}${condition.after ? "*" : ""}`,
      ];
    case "null":
    case "empty":
      return [];
  }
}

function hasStar(condition: Condition | null): boolean {
  if (condition === null) {
    return false;
  }
  switch (condition.type) {
    case "and":
    case "or":
      return condition.conditions.some(hasStar);
    case "not":
      return hasStar(condition.condition);
    case "text":
      return condition.value.includes("*");
    default:
      return false;
  }
}

function sorted(values: Iterable<string>): string[] {
  return [...new Set(values)].sort();
}

function expectRoundTrip(request: Request, expected: string[]): void {
  expect(request.or.length).toBeLessThanOrEqual(1);
  const [where] = request.or;
  if (where === undefined) {
    expect(expected).toEqual([]);
    return;
  }
  const tree = parseLogicTree(where);
  expect(printTerm(tree)).toBe(where);
  expect(sorted(listTermValues(tree))).toEqual(sorted(expected));
  const keys = new Set([...DEF.fields.map((field) => field.key), RANK]);
  expect(listTermColumns(tree).filter((name) => !keys.has(name))).toEqual([]);
}

async function readTwoPages(
  query: QueryState,
  rows: GridRow[],
): Promise<{ requests: Request[]; cursor: string | null }> {
  const { client, requests } = createRecordingClient(rows);
  const first = await dataApiRows(
    client,
    TABLE,
    DEF,
    { ...query, limit: PAGE_SIZE, want: {} },
    signal,
  );
  if (isProblem(first)) {
    throw new Error(first.code);
  }
  if (!("rows" in first)) {
    throw new Error("expected a page of rows");
  }
  await dataApiRows(
    client,
    TABLE,
    DEF,
    { ...query, cursor: first.nextCursor, limit: PAGE_SIZE, want: {} },
    signal,
  );
  await dataApiRows(
    client,
    TABLE,
    DEF,
    { ...query, limit: 0, want: { count: true } },
    signal,
  );
  return { requests, cursor: first.nextCursor };
}

describe("every read the PostgREST source builds for a random query", () => {
  test("is one well-formed request per page and count, on the table, its columns, its order and one row past the page", async () => {
    await fc.assert(
      fc.asyncProperty(arbitraryQuery, arbitraryRows, async (query, rows) => {
        if (hasStar(buildCountQuery(DEF, query).where)) {
          return;
        }
        const { requests } = await readTwoPages(query, rows);
        expect(requests).toHaveLength(3);
        const [first, second, counted] = requests;
        for (const page of [first, second]) {
          expect(page.table).toBe(TABLE);
          expect(page.select).toBe(selectColumns(DEF));
          expect(page.limit).toEqual([PAGE_SIZE + 1]);
          expect(page.order).toEqual(
            buildRowsQuery(
              DEF,
              query,
              PAGE_SIZE,
              buildKeysetCondition,
            ).order.map((term) => term.field),
          );
        }
        expect(counted.options).toEqual({ count: "exact", head: true });
        expect(counted.limit).toEqual([0]);
      }),
    );
  });

  test("parses back to the values core's condition holds, character for character, whatever PostgREST reserves in them", async () => {
    await fc.assert(
      fc.asyncProperty(arbitraryQuery, arbitraryRows, async (query, rows) => {
        const counted = buildCountQuery(DEF, query).where;
        if (hasStar(counted)) {
          return;
        }
        const { requests, cursor } = await readTwoPages(query, rows);
        const first = buildRowsQuery(
          DEF,
          query,
          PAGE_SIZE,
          buildKeysetCondition,
        );
        const next = buildRowsQuery(
          DEF,
          { ...query, cursor },
          PAGE_SIZE,
          buildKeysetCondition,
        );
        expectRoundTrip(requests[0], listConditionValues(first.where));
        expectRoundTrip(requests[1], [
          ...listConditionValues(next.where),
          ...listConditionValues(next.after),
        ]);
        expectRoundTrip(requests[2], listConditionValues(counted));
      }),
    );
  });

  test("refuses a text match holding a * before sending anything, and sends every other", async () => {
    await fc.assert(
      fc.asyncProperty(arbitraryQuery, arbitraryRows, async (query, rows) => {
        const { client, requests } = createRecordingClient(rows);
        const read = Promise.resolve(
          dataApiRows(
            client,
            TABLE,
            DEF,
            { ...query, limit: PAGE_SIZE, want: {} },
            signal,
          ),
        );
        if (hasStar(buildCountQuery(DEF, query).where)) {
          const refused = await read.then(
            () => null,
            (error: unknown) => error,
          );
          expect(refused).toBeInstanceOf(SourceError);
          expect((refused as SourceError).code).toBe("unsupported_character");
          expect(requests).toEqual([]);
        } else {
          await read;
          expect(requests).toHaveLength(1);
        }
      }),
    );
  });
});
