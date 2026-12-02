import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import { TEST_DEF } from "./grid-def.fixture.ts";
import type { BaseGridDef } from "./grid-def.ts";
import { resolveLimits } from "./limits.ts";
import { toLiteralQuery } from "./literal-filters.ts";
import { FILTER_OPS, isFieldOp, isFilterOp, isLiteralOp } from "./operators.ts";
import { defaultQuery } from "./query-actions.ts";
import { FILTER_MAX, type Filter, type QueryState } from "./query-state.ts";
import {
  validateFilterOps,
  isValidFieldValue,
  isValidSearchValue,
  SEARCH_MAX_LENGTH,
  SEARCH_MIN_LENGTH,
  validateQueryValues,
} from "./query-validate.ts";
import {
  arbitraryDay,
  arbitraryInstant,
  arbitraryQuery,
  arbitraryText,
  FC_PARAMS,
  FC_TIMEOUT,
  WIDE_DEF,
} from "./query.fixture.ts";

const DEF: BaseGridDef = {
  ...TEST_DEF,
  fields: [...TEST_DEF.fields, { key: "due", label: "Due", type: "date" }],
};

describe("a value Postgres would refuse never reaches it", () => {
  test("an instant is an ISO date with an optional time and zone", () => {
    const valid = [
      "2026-03-01",
      "2026-03-01T10:15",
      "2026-03-01T10:15:30Z",
      "2026-03-01T10:15:30.123456Z",
      "2026-03-01 10:15:30+02:00",
    ];
    for (const value of valid) {
      expect(isValidFieldValue(DEF, "created_at", value)).toBe(true);
    }
    const invalid = [
      "1",
      "a 1",
      "March 1, 2026",
      "2023-02-31T00:00:00Z",
      "0000-01-01T00:00:00Z",
      "2026-03-01T10:15:30Z; DROP",
    ];
    for (const value of invalid) {
      expect(isValidFieldValue(DEF, "created_at", value)).toBe(false);
    }
  });

  test("a day is a real day in a year Postgres has", () => {
    expect(isValidFieldValue(DEF, "due", "2026-03-01")).toBe(true);
    expect(isValidFieldValue(DEF, "due", "0000-01-01")).toBe(false);
    expect(isValidFieldValue(DEF, "due", "2026-02-31")).toBe(false);
  });

  test("text never carries a NUL byte", () => {
    expect(isValidFieldValue(DEF, "name", "Ann")).toBe(true);
    expect(isValidFieldValue(DEF, "name", "An\u0000n")).toBe(false);
  });
});

describe("the export limit", () => {
  test("zero turns export off, and no other limit may be zero", () => {
    expect(resolveLimits({ exportLimit: 0 }).exportLimit).toBe(0);
    expect(() => resolveLimits({ exportLimit: -1 })).toThrow("exportLimit");
    expect(() => resolveLimits({ countCap: 0 })).toThrow("countCap");
  });
});

const NUL = "\u0000";

function isRealDay(year: number, month: number, day: number): boolean {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function pad(value: number, length: number): string {
  return String(value).padStart(length, "0");
}

function corrupt(filter: Filter): Filter | null {
  if ("values" in filter) {
    return { ...filter, values: [NUL, ...filter.values.slice(1)] };
  }
  if ("value" in filter) {
    return { ...filter, value: NUL };
  }
  if ("min" in filter) {
    return { ...filter, min: NUL };
  }
  return null;
}

function getExpectedOpProblem(def: BaseGridDef, filters: Filter[]) {
  for (const filter of filters) {
    const field = def.fields.find((item) => item.key === filter.field);
    if (!field) {
      continue;
    }
    const params = { field: filter.field, op: filter.op };
    if (!isFilterOp(filter.op) || !isFieldOp(field, filter.op)) {
      return { code: "invalid_op", params };
    }
    if (isLiteralOp(field, filter.op)) {
      return { code: "literal_required", params };
    }
  }
  return null;
}

function query(patch: Partial<QueryState>): QueryState {
  return { ...defaultQuery(WIDE_DEF), ...patch };
}

describe("query validation properties", () => {
  test(
    "a search is valid exactly when its trimmed length is within the bounds, whatever surrounds it",
    () => {
      const space = fc.string({
        unit: fc.constantFrom(" ", "\t", "\n"),
        maxLength: 4,
      });
      const core = fc.string({ maxLength: SEARCH_MAX_LENGTH + 4 });
      fc.assert(
        fc.property(space, core, space, (before, value, after) => {
          const length = value.trim().length;
          const expected =
            length >= SEARCH_MIN_LENGTH && length <= SEARCH_MAX_LENGTH;
          expect(isValidSearchValue(value)).toBe(expected);
          expect(isValidSearchValue(`${before}${value}${after}`)).toBe(
            expected,
          );
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "every id, integer, day, instant, option and boolean the code writes is a valid value",
    () => {
      const integer = fc.integer({ min: -(10 ** 15 - 1), max: 10 ** 15 - 1 });
      fc.assert(
        fc.property(
          fc.uuid(),
          integer,
          arbitraryDay,
          arbitraryInstant,
          fc.constantFrom("a", "b", "c"),
          fc.boolean(),
          (id, number, day, instant, option, flag) => {
            expect(isValidFieldValue(WIDE_DEF, "id", id)).toBe(true);
            expect(isValidFieldValue(WIDE_DEF, "number", String(number))).toBe(
              true,
            );
            expect(isValidFieldValue(WIDE_DEF, "total", String(number))).toBe(
              true,
            );
            expect(isValidFieldValue(WIDE_DEF, "day", day)).toBe(true);
            expect(isValidFieldValue(WIDE_DEF, "created_at", instant)).toBe(
              true,
            );
            expect(isValidFieldValue(WIDE_DEF, "created_at", day)).toBe(true);
            expect(isValidFieldValue(WIDE_DEF, "category", option)).toBe(true);
            expect(isValidFieldValue(WIDE_DEF, "flag", String(flag))).toBe(
              true,
            );
          },
        ),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "a day is valid exactly when the calendar has it",
    () => {
      fc.assert(
        fc.property(
          fc.integer({ min: 1, max: 9999 }),
          fc.integer({ min: 1, max: 12 }),
          fc.integer({ min: 1, max: 31 }),
          (year, month, day) => {
            const value = `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
            expect(isValidFieldValue(WIDE_DEF, "day", value)).toBe(
              isRealDay(year, month, day),
            );
          },
        ),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "text is valid exactly when it is 1 to 200 characters with no NUL, and an option or a boolean only when it is one",
    () => {
      const raw = fc.oneof(
        fc.string({ maxLength: 210 }),
        fc.string({ unit: "binary", maxLength: 8 }),
        fc.constantFrom("a", "b", "c", "true", "false", NUL),
      );
      fc.assert(
        fc.property(raw, (value) => {
          expect(isValidFieldValue(WIDE_DEF, "name", value)).toBe(
            value.length > 0 && value.length <= 200 && !value.includes(NUL),
          );
          expect(isValidFieldValue(WIDE_DEF, "category", value)).toBe(
            ["a", "b", "c"].includes(value),
          );
          expect(isValidFieldValue(WIDE_DEF, "flag", value)).toBe(
            value === "true" || value === "false",
          );
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "a valid query passes, and one bad value in its first filter with a value is refused for that field",
    () => {
      fc.assert(
        fc.property(arbitraryQuery, (valid) => {
          const literal = toLiteralQuery(WIDE_DEF, valid, null);
          expect(validateQueryValues(WIDE_DEF, literal)).toBeNull();
          const at = literal.filters.findIndex(
            (filter) => corrupt(filter) !== null,
          );
          if (at < 0) {
            return;
          }
          const filters = literal.filters.map((filter, index) =>
            index === at ? (corrupt(filter) as Filter) : filter,
          );
          expect(
            validateQueryValues(WIDE_DEF, { ...literal, filters }),
          ).toEqual({
            code: "invalid_value",
            params: { field: literal.filters[at].field },
          });
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "the operator check refuses the first operator its field's filter type does not take or only the browser resolves, and skips unknown fields",
    () => {
      const filter = fc
        .record({
          field: fc.oneof(
            fc.constantFrom(...WIDE_DEF.fields.map((field) => field.key)),
            arbitraryText,
          ),
          op: fc.oneof(fc.constantFrom(...FILTER_OPS), arbitraryText),
        })
        .map((item) => ({ ...item, value: "x" }) as unknown as Filter);
      fc.assert(
        fc.property(
          fc.array(filter, { maxLength: FILTER_MAX + 1 }),
          (filters) => {
            const problem = validateFilterOps(WIDE_DEF, query({ filters }));
            if (filters.length > FILTER_MAX) {
              expect(problem?.code).toBe("too_many_filters");
              return;
            }
            expect(problem).toEqual(getExpectedOpProblem(WIDE_DEF, filters));
          },
        ),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});

describe("the problem a query gets", () => {
  function expectCode(patch: Partial<QueryState>, code: string): void {
    expect(validateQueryValues(WIDE_DEF, query(patch))?.code).toBe(code);
  }

  test("each part of the query is refused with its own code", () => {
    const status: Filter = { field: "status", op: "any_of", values: ["open"] };
    expectCode(
      { filters: Array.from({ length: FILTER_MAX + 1 }, () => status) },
      "too_many_filters",
    );
    expectCode(
      { filters: [{ field: "missing", op: "blank" }] },
      "unknown_field",
    );
    expectCode(
      { filters: [{ field: "name", op: "greater_than", value: "a" }] },
      "invalid_op",
    );
    expectCode(
      {
        filters: [
          {
            field: "status",
            op: "any_of",
            values: Array.from({ length: 21 }, () => "open"),
          },
        ],
      },
      "too_many_values",
    );
    expectCode(
      { filters: [{ field: "status", op: "any_of", values: [null] }] },
      "invalid_value",
    );
    expectCode({ group: ["missing"] }, "unknown_field");
    expectCode({ combine: "xor" as "or" }, "invalid_value");
    expectCode({ search: "ab" }, "search_length");
    expectCode(
      {
        sort: [
          { field: "created_at", direction: "desc" },
          { field: "total", direction: "asc" },
          { field: "number", direction: "asc" },
          { field: "name", direction: "asc" },
        ],
      },
      "too_many_sorts",
    );
    expectCode(
      { sort: [{ field: "total", direction: "up" as "asc" }] },
      "invalid_sort_direction",
    );
    expectCode(
      {
        sort: [
          { field: "created_at", direction: "desc" },
          { field: "missing", direction: "asc" },
        ],
      },
      "unknown_field",
    );
    expectCode(
      {
        sort: [
          { field: "created_at", direction: "desc" },
          { field: "created_at", direction: "asc" },
        ],
      },
      "invalid_value",
    );
  });

  test("a valid query has no problem", () => {
    expect(validateQueryValues(WIDE_DEF, query({}))).toBeNull();
  });
});
