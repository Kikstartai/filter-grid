import fc from "fast-check";

import { DATE_PRESETS } from "./date-presets.ts";
import {
  getField,
  type BaseFieldDef,
  type BaseGridDef,
  type GridRow,
  type GridValue,
  type IndexDef,
  type SortState,
} from "./grid-def.ts";
import { TEST_DEF } from "./grid-def.fixture.ts";
import { createMemorySource } from "./memory-source.ts";
import {
  getOperatorShape,
  listFixedValues,
  resolveFieldKind,
  type FilterOp,
} from "./operators.ts";
import {
  FILTER_MAX,
  SORT_MAX,
  TEXT_MAX_LENGTH,
  withThenBy,
  type Filter,
  type QueryState,
} from "./query-state.ts";
import { normalizeQuery } from "./query-store.ts";
import { SEARCH_MAX_LENGTH, SEARCH_MIN_LENGTH } from "./query-validate.ts";

export const WIDE_DEF: BaseGridDef = {
  ...TEST_DEF,
  fields: [
    ...TEST_DEF.fields,
    {
      key: "kind",
      label: "Kind",
      type: "enum",
      nullable: true,
      options: [
        { value: "a", label: "A" },
        { value: "b", label: "B" },
        { value: "c", label: "C" },
      ],
    },
    { key: "flag", label: "Flag", type: "boolean" },
    { key: "ratio", label: "Ratio", type: "decimal" },
    { key: "day", label: "Day", type: "date" },
    { key: "tags", label: "Tags", type: "array" },
  ],
};
export const WIDE_CAPABILITIES = createMemorySource(WIDE_DEF, []).capabilities;

const FC_RUNS = Number(process.env.FC_RUNS) || 0;
export const FC_PARAMS = FC_RUNS > 0 ? { numRuns: FC_RUNS } : {};
export const FC_TIMEOUT = FC_RUNS > 0 ? 600_000 : 5_000;
export const SEPARATORS = [
  "..",
  "!",
  "(",
  ")",
  ",",
  ".",
  "&",
  "=",
  "+",
  "%",
  " ",
];

export function getWideField(key: string): BaseFieldDef {
  const field = getField(WIDE_DEF, key);
  if (!field) {
    throw new Error(key);
  }
  return field;
}

const unit = fc.oneof(
  fc.constantFrom(...SEPARATORS),
  fc.string({ unit: "binary", minLength: 1, maxLength: 1 }),
);
export const arbitraryText = fc.string({ unit, maxLength: 12 });

export const arbitraryInstant = fc
  .date({
    min: new Date("1000-01-01T00:00:00Z"),
    max: new Date("9999-12-31T23:59:59Z"),
    noInvalidDate: true,
  })
  .map((date) => date.toISOString());

export const arbitraryDay = arbitraryInstant.map((value) => value.slice(0, 10));

export const arbitraryDecimal = fc
  .tuple(fc.integer(), fc.option(fc.nat({ max: 999_999_999 })))
  .map(([whole, part]) => (part === null ? `${whole}` : `${whole}.${part}`));

function arbitraryBound(field: BaseFieldDef): fc.Arbitrary<string> {
  switch (field.type) {
    case "decimal":
      return arbitraryDecimal;
    case "date":
      return arbitraryDay;
    case "datetime":
      return fc.oneof(arbitraryInstant, arbitraryDay);
    default:
      return fc.integer().map(String);
  }
}

export const arbitraryTextValue = arbitraryText.filter((value) => {
  const length = value.trim().length;
  return length > 0 && length <= TEXT_MAX_LENGTH;
});

export function arbitraryOperand(field: BaseFieldDef): fc.Arbitrary<string> {
  return resolveFieldKind(field) === "text"
    ? arbitraryTextValue
    : arbitraryBound(field);
}

function arbitraryChoices(field: BaseFieldDef): fc.Arbitrary<string[]> {
  const fixed = listFixedValues(field);
  if (fixed) {
    return fc.subarray(fixed, { minLength: 1 });
  }
  if (field.type === "id") {
    return fc.uniqueArray(fc.uuid(), { minLength: 1, maxLength: 3 });
  }
  return fc.uniqueArray(
    arbitraryText.filter((value) => value.length > 0),
    { minLength: 1, maxLength: 4 },
  );
}

function arbitraryListValues(
  field: BaseFieldDef,
  op: FilterOp,
): fc.Arbitrary<(string | null)[]> {
  const values = arbitraryChoices(field);
  if (field.nullable !== true || op === "all_of") {
    return values;
  }
  return fc
    .tuple(values, fc.boolean())
    .map(([picked, blank]): (string | null)[] =>
      blank ? [...picked, null] : picked,
    );
}

export function arbitraryFilterOf(
  field: BaseFieldDef,
  op: FilterOp,
): fc.Arbitrary<Filter> {
  const { key } = field;
  switch (getOperatorShape(op)) {
    case "one":
      return arbitraryOperand(field).map(
        (value) => ({ field: key, op, value }) as Filter,
      );
    case "pair":
      return fc
        .tuple(arbitraryOperand(field), arbitraryOperand(field))
        .map(([min, max]) => ({ field: key, op, min, max }) as Filter);
    case "list":
      return arbitraryListValues(field, op).map(
        (values) => ({ field: key, op, values }) as Filter,
      );
    case "preset":
      return fc
        .constantFrom(...DATE_PRESETS)
        .map((preset) => ({ field: key, op: "in_period", preset }) as Filter);
    case "none":
      return fc.constant({ field: key, op } as Filter);
  }
}

export const arbitraryFilter = fc.oneof(
  ...Object.entries(WIDE_CAPABILITIES.filterOps).flatMap(([key, ops]) =>
    ops.map((op) => arbitraryFilterOf(getWideField(key), op)),
  ),
);

// The URL holds one key per field and operator, so a list or a valueless filter appears once per field and operator.
function filterIdentity(filter: Filter): string {
  const shape = getOperatorShape(filter.op);
  return shape === "list" || shape === "none"
    ? `${filter.field}:${filter.op}`
    : JSON.stringify(filter);
}

const arbitrarySorts: fc.Arbitrary<SortState[]> = fc.uniqueArray(
  fc.record({
    field: fc.constantFrom(...WIDE_CAPABILITIES.sortFields),
    direction: fc.constantFrom("asc" as const, "desc" as const),
  }),
  {
    minLength: 1,
    maxLength: SORT_MAX,
    selector: (sort) => sort.field,
  },
);

export const arbitrarySearch = fc
  .string({ unit, minLength: SEARCH_MIN_LENGTH, maxLength: SEARCH_MAX_LENGTH })
  .filter((value) => {
    const length = value.trim().length;
    return length >= SEARCH_MIN_LENGTH && length <= SEARCH_MAX_LENGTH;
  });

function isUsable(query: QueryState): boolean {
  return normalizeQuery(WIDE_DEF, WIDE_CAPABILITIES, query) === query;
}

export const arbitraryQuery: fc.Arbitrary<QueryState> = fc
  .record({
    filters: fc.uniqueArray(arbitraryFilter, {
      maxLength: FILTER_MAX,
      selector: filterIdentity,
    }),
    combine: fc.constantFrom("and" as const, "or" as const),
    search: fc.option(arbitrarySearch),
    sorts: arbitrarySorts,
    group: fc.option(fc.constantFrom(...WIDE_CAPABILITIES.groupFields)),
    cursor: fc.option(arbitraryText),
  })
  .map(({ sorts: [sort, ...thenBy], ...rest }) =>
    withThenBy({ ...rest, sort }, thenBy),
  )
  .filter(isUsable);

export function arbitraryCell(field: BaseFieldDef): fc.Arbitrary<GridValue> {
  const fixed = listFixedValues(field);
  if (fixed) {
    return fc.option(fc.constantFrom(...fixed));
  }
  switch (field.type) {
    case "integer":
    case "money":
      return fc.option(fc.integer());
    case "decimal":
      return fc.option(fc.double({ noNaN: true, noDefaultInfinity: true }));
    case "date":
      return fc.option(arbitraryDay);
    case "datetime":
      return fc.option(arbitraryInstant);
    case "id":
      return fc.option(fc.uuid());
    case "array":
      return fc.option(fc.array(arbitraryText, { maxLength: 4 }));
    default:
      return fc.option(fc.oneof(arbitraryText, fc.constant("")));
  }
}

export const arbitraryRows: fc.Arbitrary<GridRow[]> = fc.uniqueArray(
  fc.record(
    Object.fromEntries(
      WIDE_DEF.fields.map((field) => [
        field.key,
        field.key === "id" ? fc.uuid() : arbitraryCell(field),
      ]),
    ),
  ) as fc.Arbitrary<GridRow>,
  { maxLength: 12, selector: (row) => row.id },
);

const INDEX_KEYS = WIDE_DEF.fields.map((field) => field.key);

export const arbitraryIndexes: fc.Arbitrary<IndexDef[]> = fc.array(
  fc.oneof(
    fc.record({
      filter: fc.subarray(INDEX_KEYS),
      sort: fc.array(fc.constantFrom(...INDEX_KEYS), {
        minLength: 1,
        maxLength: 3,
      }),
    }),
    fc.record({ text: fc.constantFrom(...INDEX_KEYS) }),
    fc.record({ array: fc.constantFrom(...INDEX_KEYS) }),
  ),
  { maxLength: 8 },
);
