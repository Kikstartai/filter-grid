import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import { isPointBounds, toFilterBounds } from "./condition.ts";
import { compareDecimal, decimalOf, toDecimal } from "./decimal.ts";
import {
  canExpandNoneOf,
  convertFilter,
  expandNoneOf,
  fromDayBound,
  fromNumberBound,
  toNumberBound,
} from "./filter-values.ts";
import { listKeptValues, matchesFilter } from "./match-row.ts";
import type { BaseFieldDef } from "./grid-def.ts";
import {
  FILTER_OPS,
  getFilterValueType,
  isFieldOp,
  listFieldOps,
  listFixedValues,
  resolveFilterType,
  type FilterOp,
  type FilterValueType,
} from "./operators.ts";
import type { Filter, ListFilter } from "./query-state.ts";
import {
  arbitraryCell,
  arbitraryDay,
  arbitraryFilterOf,
  arbitraryOperand,
  arbitraryTextValue,
  FC_PARAMS,
  FC_TIMEOUT,
  WIDE_DEF,
} from "./query.fixture.ts";

const SIZE: BaseFieldDef = { key: "size", label: "Size", type: "integer" };
const RATE: BaseFieldDef = {
  key: "rate",
  label: "Rate",
  type: "decimal",
  nullable: true,
};
const PRICE: BaseFieldDef = { key: "price", label: "Price", type: "money" };
const NAME: BaseFieldDef = {
  key: "name",
  label: "Name",
  type: "text",
  nullable: true,
};
const STATUS: BaseFieldDef = {
  key: "status",
  label: "Status",
  type: "enum",
  nullable: true,
  options: [
    { value: "open", label: "Open" },
    { value: "done", label: "Done" },
    { value: "closed", label: "Closed" },
  ],
};
const STARRED: BaseFieldDef = {
  key: "starred",
  label: "Starred",
  type: "boolean",
};
const TAGS: BaseFieldDef = {
  key: "tags",
  label: "Tags",
  type: "array",
  nullable: true,
};

const END = "2026-03-03T23:59:59.999999Z";

function closed(min: string | null, max: string | null) {
  return { min, max, minOpen: false, maxOpen: false, outside: false };
}

function list(
  field: BaseFieldDef,
  op: ListFilter["op"],
  values: (string | null)[],
): ListFilter {
  return { field: field.key, op, values };
}

describe("the bounds of a compared filter", () => {
  test("a number keeps its value on each side the operator names", () => {
    const at = (filter: Filter) => toFilterBounds(filter);
    expect(at({ field: "size", op: "eq", value: "5" })).toEqual(
      closed("5", "5"),
    );
    expect(at({ field: "size", op: "neq", value: "5" })).toEqual({
      ...closed("5", "5"),
      outside: true,
    });
    expect(at({ field: "size", op: "gt", value: "5" })).toEqual({
      ...closed("5", null),
      minOpen: true,
    });
    expect(at({ field: "size", op: "gte", value: "5" })).toEqual(
      closed("5", null),
    );
    expect(at({ field: "size", op: "lt", value: "9" })).toEqual({
      ...closed(null, "9"),
      maxOpen: true,
    });
    expect(at({ field: "size", op: "lte", value: "9" })).toEqual(
      closed(null, "9"),
    );
    expect(at({ field: "size", op: "between", min: "5", max: "9" })).toEqual(
      closed("5", "9"),
    );
    expect(
      at({ field: "size", op: "not_between", min: "5", max: "9" }),
    ).toEqual({ ...closed("5", "9"), outside: true });
  });

  test("an operator that compares nothing has no bounds", () => {
    expect(toFilterBounds({ field: "size", op: "blank" })).toBeNull();
    expect(toFilterBounds(list(STATUS, "in", ["open"]))).toBeNull();
    expect(
      toFilterBounds({ field: "due", op: "in_period", preset: "today" }),
    ).toBeNull();
    expect(
      toFilterBounds({ field: "name", op: "contains", value: "a" }),
    ).toBeNull();
  });

  test("an instant on a datetime and a day on a date are taken as they are", () => {
    const instant = "2026-03-03T10:00:00Z";
    expect(
      toFilterBounds({
        field: "created_at",
        op: "eq",
        value: instant,
      }),
    ).toEqual(closed(instant, instant));
    expect(
      toFilterBounds({
        field: "due",
        op: "gt",
        value: "2026-03-03",
      }),
    ).toEqual({ ...closed("2026-03-03", null), minOpen: true });
  });

  test("a point is one value on both sides", () => {
    expect(isPointBounds(closed("5", "5"))).toBe(true);
    expect(isPointBounds(closed("5", "9"))).toBe(false);
    expect(isPointBounds(closed(null, null))).toBe(false);
  });
});

describe("the wire form of a bound", () => {
  test("an instant reads back as its day", () => {
    expect(fromDayBound(END)).toBe("2026-03-03");
  });

  test("money travels in cents, an integer rounded and a decimal as it is", () => {
    expect(toNumberBound(PRICE, 12.34)).toBe("1234");
    expect(toNumberBound(SIZE, 2.6)).toBe("3");
    expect(toNumberBound(RATE, 1.5)).toBe("1.5");
    expect(toNumberBound(SIZE, null)).toBeNull();
    expect(fromNumberBound(PRICE, "1234")).toBe(12.34);
    expect(fromNumberBound(SIZE, "7")).toBe(7);
    expect(fromNumberBound(SIZE, null)).toBeNull();
  });
});

describe("a filter turned into another operator", () => {
  const between: Filter = { field: "size", op: "between", min: "5", max: "9" };

  test("the same operator is the same filter", () => {
    expect(convertFilter(between, "between")).toBe(between);
  });

  test("a pair keeps its first value as one, and one value becomes both sides", () => {
    expect(convertFilter(between, "gt")).toEqual({
      field: "size",
      op: "gt",
      value: "5",
    });
    expect(convertFilter(between, "not_between")).toEqual({
      field: "size",
      op: "not_between",
      min: "5",
      max: "9",
    });
    expect(
      convertFilter({ field: "size", op: "eq", value: "4" }, "between"),
    ).toEqual({ field: "size", op: "between", min: "4", max: "4" });
  });

  test("a list moves between list operators, and holds-all drops the blank", () => {
    const any = list(TAGS, "in", ["a", null]);
    expect(convertFilter(any, "none_of")).toEqual(
      list(TAGS, "none_of", ["a", null]),
    );
    expect(convertFilter(any, "all_of")).toEqual(list(TAGS, "all_of", ["a"]));
    expect(convertFilter(list(TAGS, "in", [null]), "all_of")).toBeNull();
  });

  test("a list and a single value do not turn into each other", () => {
    expect(convertFilter(list(TAGS, "in", ["a"]), "eq")).toBeNull();
    expect(
      convertFilter({ field: "size", op: "eq", value: "4" }, "in"),
    ).toBeNull();
    expect(convertFilter({ field: "size", op: "blank" }, "eq")).toBeNull();
  });

  test("an operator with no value keeps only the field, and a period is never a target", () => {
    expect(convertFilter(between, "blank")).toEqual({
      field: "size",
      op: "blank",
    });
    expect(convertFilter(between, "in_period")).toBeNull();
    expect(
      convertFilter(
        { field: "due", op: "in_period", preset: "today" },
        "between",
      ),
    ).toBeNull();
  });
});

describe("none of a field's fixed values", () => {
  test("is any of the values it keeps, or blank when the field may be", () => {
    expect(expandNoneOf(STATUS, list(STATUS, "none_of", ["open"]))).toEqual(
      list(STATUS, "in", ["done", "closed", null]),
    );
    expect(
      expandNoneOf(STATUS, list(STATUS, "none_of", ["open", null])),
    ).toEqual(list(STATUS, "in", ["done", "closed"]));
    expect(expandNoneOf(STARRED, list(STARRED, "none_of", ["true"]))).toEqual(
      list(STARRED, "in", ["false"]),
    );
  });

  test("can expand only to between one value and the field's cap", () => {
    expect(canExpandNoneOf(STATUS, list(STATUS, "none_of", ["open"]))).toBe(
      true,
    );
    expect(
      canExpandNoneOf(STARRED, list(STARRED, "none_of", ["true", "false"])),
    ).toBe(false);
    expect(
      canExpandNoneOf(
        STATUS,
        list(STATUS, "none_of", ["open", "done", "closed"]),
      ),
    ).toBe(true);
    expect(
      canExpandNoneOf(
        STATUS,
        list(STATUS, "none_of", ["open", "done", "closed", null]),
      ),
    ).toBe(false);
    const capped = { ...STATUS, maxValues: 2 };
    expect(canExpandNoneOf(capped, list(STATUS, "none_of", ["open"]))).toBe(
      false,
    );
    expect(
      canExpandNoneOf(capped, list(STATUS, "none_of", ["open", "done"])),
    ).toBe(true);
  });
});

describe("whether a cell matches a filter", () => {
  test("a compared filter reads the cell as a number or an instant", () => {
    const greater: Filter = { field: "size", op: "gt", value: "5" };
    expect(matchesFilter(SIZE, greater, 5)).toBe(false);
    expect(matchesFilter(SIZE, greater, 6)).toBe(true);
    const outside: Filter = {
      field: "rate",
      op: "not_between",
      min: "1",
      max: "2",
    };
    expect(matchesFilter(RATE, outside, 1.5)).toBe(false);
    expect(matchesFilter(RATE, outside, 2.5)).toBe(true);
    expect(matchesFilter(RATE, outside, null)).toBe(true);
    expect(
      matchesFilter(
        RATE,
        { field: "rate", op: "between", min: "1", max: "2" },
        null,
      ),
    ).toBe(false);
  });

  test("the text operators ignore case and the value's spaces, and equals is exact", () => {
    const at = (op: Filter["op"], value: string, cell: string | null) =>
      matchesFilter(NAME, { field: "name", op, value } as Filter, cell);
    expect(at("contains", " VOICE ", "Invoice")).toBe(true);
    expect(at("starts_with", "inv", "Invoice")).toBe(true);
    expect(at("ends_with", "ICE", "Invoice")).toBe(true);
    expect(at("contains", "x", null)).toBe(false);
    expect(at("not_contains", "x", null)).toBe(true);
    expect(at("not_contains", "voice", "Invoice")).toBe(false);
    expect(at("eq", " Invoice ", "Invoice")).toBe(true);
    expect(at("eq", "invoice", "Invoice")).toBe(false);
    expect(at("neq", "invoice", "Invoice")).toBe(true);
    expect(at("neq", "x", null)).toBe(true);
  });

  test("blank is a missing value, an empty text or an empty list", () => {
    const blank: Filter = { field: "name", op: "blank" };
    const filled: Filter = { field: "name", op: "not_blank" };
    for (const cell of [null, undefined, "", []]) {
      expect(matchesFilter(NAME, blank, cell)).toBe(true);
      expect(matchesFilter(NAME, filled, cell)).toBe(false);
    }
    expect(matchesFilter(NAME, blank, "a")).toBe(false);
    expect(matchesFilter(NAME, filled, "a")).toBe(true);
  });

  test("a list matches a value, a shared array value or a blank cell when null is in it", () => {
    const status = list(STATUS, "in", ["open", null]);
    expect(matchesFilter(STATUS, status, "open")).toBe(true);
    expect(matchesFilter(STATUS, status, "done")).toBe(false);
    expect(matchesFilter(STATUS, status, null)).toBe(true);
    expect(matchesFilter(STARRED, list(STARRED, "in", ["true"]), true)).toBe(
      true,
    );
    expect(matchesFilter(STATUS, list(STATUS, "none_of", ["open"]), null)).toBe(
      true,
    );
    expect(
      matchesFilter(STATUS, list(STATUS, "none_of", ["open", null]), null),
    ).toBe(false);
    const tags = ["red", "blue"];
    expect(matchesFilter(TAGS, list(TAGS, "in", ["blue", "x"]), tags)).toBe(
      true,
    );
    expect(
      matchesFilter(TAGS, list(TAGS, "all_of", ["red", "blue"]), tags),
    ).toBe(true);
    expect(matchesFilter(TAGS, list(TAGS, "all_of", ["red", "x"]), tags)).toBe(
      false,
    );
    expect(matchesFilter(TAGS, list(TAGS, "all_of", ["red"]), null)).toBe(
      false,
    );
    expect(matchesFilter(TAGS, list(TAGS, "none_of", ["red"]), tags)).toBe(
      false,
    );
    expect(matchesFilter(TAGS, list(TAGS, "none_of", ["x"]), tags)).toBe(true);
    expect(matchesFilter(TAGS, list(TAGS, "in", [null]), [])).toBe(true);
  });
});

describe("a filter test", () => {
  test("an operator the field's filter type does not take matches nothing", () => {
    const filter: Filter = { field: NAME.key, op: "gt", value: "a" };
    expect(matchesFilter(NAME, filter, "b")).toBe(false);
    expect(matchesFilter(NAME, filter, null)).toBe(false);
  });
});

const NEGATIONS: [FilterOp, FilterOp][] = [
  ["eq", "neq"],
  ["between", "not_between"],
  ["contains", "not_contains"],
  ["in", "none_of"],
  ["blank", "not_blank"],
];

const COMPARISONS: [FilterOp, (order: number) => boolean][] = [
  ["eq", (order) => order === 0],
  ["gt", (order) => order > 0],
  ["gte", (order) => order >= 0],
  ["lt", (order) => order < 0],
  ["lte", (order) => order <= 0],
];

function compareToBound(
  field: BaseFieldDef,
  cell: number,
  bound: string,
): number {
  if (field.type === "decimal") {
    return compareDecimal(
      toDecimal(cell) ?? decimalOf(0),
      toDecimal(bound) ?? decimalOf(0),
    );
  }
  return Math.sign(cell - Number(bound));
}

const TEXT_OPS: FilterOp[] = [
  "eq",
  "neq",
  "contains",
  "not_contains",
  "starts_with",
  "ends_with",
];

const VALUE_KEYS: Record<FilterValueType, string[]> = {
  value: ["value"],
  between: ["max", "min"],
  period: ["preset"],
  list: ["values"],
  blank: [],
};

const FIXED_FIELDS = [STATUS, STARRED];
const NUMBER_FIELDS = WIDE_DEF.fields.filter(
  (field) => resolveFilterType(field) === "number",
);
const TEXT_FIELDS = WIDE_DEF.fields.filter(
  (field) => resolveFilterType(field) === "text",
);

function listFieldOpPairs(
  ops: readonly FilterOp[],
): [BaseFieldDef, FilterOp][] {
  return WIDE_DEF.fields.flatMap((field) =>
    ops
      .filter((op) => isFieldOp(field, op))
      .map((op): [BaseFieldDef, FilterOp] => [field, op]),
  );
}

function arbitraryFixedCell(field: BaseFieldDef): fc.Arbitrary<string | null> {
  const values = fc.constantFrom(...(listFixedValues(field) ?? []));
  return field.nullable ? fc.option(values) : values;
}

describe("filter values properties", () => {
  test(
    "a negated operator matches exactly the cells its positive twin does not, and drops a missing value on a field that is never blank",
    () => {
      const cases = WIDE_DEF.fields.flatMap((field) =>
        NEGATIONS.filter(([positive]) => isFieldOp(field, positive)).map(
          ([positive, negative]) => ({ field, positive, negative }),
        ),
      );
      const arbitrary = fc
        .constantFrom(...cases)
        .chain(({ field, positive, negative }) =>
          fc.record({
            field: fc.constant(field),
            negative: fc.constant(negative),
            filter: arbitraryFilterOf(field, positive),
            cell: arbitraryCell(field),
          }),
        );
      fc.assert(
        fc.property(arbitrary, ({ field, negative, filter, cell }) => {
          const negated = { ...filter, op: negative } as Filter;
          const absent = cell === null || cell === undefined;
          expect(matchesFilter(field, negated, cell)).toBe(
            absent && field.nullable !== true
              ? false
              : !matchesFilter(field, filter, cell),
          );
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "a compared number matches as the plain comparison does, and between is both of its sides",
    () => {
      const arbitrary = fc.constantFrom(...NUMBER_FIELDS).chain((field) =>
        fc.record({
          field: fc.constant(field),
          value: arbitraryOperand(field),
          max: arbitraryOperand(field),
          cell: fc.oneof(
            fc.integer(),
            fc.double({ noNaN: true, noDefaultInfinity: true }),
          ),
        }),
      );
      fc.assert(
        fc.property(arbitrary, ({ field, value, max, cell }) => {
          for (const [op, compare] of COMPARISONS) {
            const filter = { field: field.key, op, value } as Filter;
            expect(matchesFilter(field, filter, cell)).toBe(
              compare(compareToBound(field, cell, value)),
            );
          }
          const between: Filter = {
            field: field.key,
            op: "between",
            min: value,
            max,
          };
          expect(matchesFilter(field, between, cell)).toBe(
            compareToBound(field, cell, value) >= 0 &&
              compareToBound(field, cell, max) <= 0,
          );
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "spaces around a text filter's value change nothing",
    () => {
      const arbitrary = fc.constantFrom(...TEXT_FIELDS).chain((field) =>
        fc.record({
          field: fc.constant(field),
          op: fc.constantFrom(...TEXT_OPS),
          value: arbitraryTextValue,
          pad: fc.string({ unit: fc.constantFrom(" ", "\t"), maxLength: 3 }),
          cell: arbitraryCell(field),
        }),
      );
      fc.assert(
        fc.property(arbitrary, ({ field, op, value, pad, cell }) => {
          const plain = { field: field.key, op, value } as Filter;
          const padded = { ...plain, value: `${pad}${value}${pad}` } as Filter;
          expect(matchesFilter(field, padded, cell)).toBe(
            matchesFilter(field, plain, cell),
          );
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "the kept values are the values every filter matches, in order, and another filter only removes some",
    () => {
      const arbitrary = fc.constantFrom(...FIXED_FIELDS).chain((field) => {
        const filter = fc.oneof(
          ...listFieldOps(field).map((op) => arbitraryFilterOf(field, op)),
        );
        return fc.record({
          field: fc.constant(field),
          filters: fc.array(filter, { maxLength: 3 }),
          extra: filter,
          values: fc.subarray(listFixedValues(field) ?? []),
        });
      });
      fc.assert(
        fc.property(arbitrary, ({ field, filters, extra, values }) => {
          const kept = listKeptValues(field, filters, values);
          expect(kept).toEqual(
            values.filter((value) =>
              filters.every((filter) => matchesFilter(field, filter, value)),
            ),
          );
          const narrower = listKeptValues(field, [...filters, extra], values);
          expect(narrower.every((value) => kept.includes(value))).toBe(true);
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "none of some fixed values matches the same cells as the any of it expands to",
    () => {
      const arbitrary = fc.constantFrom(...FIXED_FIELDS).chain((field) =>
        fc.record({
          field: fc.constant(field),
          filter: arbitraryFilterOf(field, "none_of"),
          cell: arbitraryFixedCell(field),
        }),
      );
      fc.assert(
        fc.property(arbitrary, ({ field, filter, cell }) => {
          const expanded = expandNoneOf(field, filter as ListFilter);
          expect(matchesFilter(field, expanded, cell)).toBe(
            matchesFilter(field, filter, cell),
          );
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "a converted filter is null or the target operator on the same field, in that operator's shape",
    () => {
      const arbitrary = fc
        .constantFrom(...listFieldOpPairs(FILTER_OPS))
        .chain(([field, op]) =>
          fc.record({
            filter: arbitraryFilterOf(field, op),
            target: fc.constantFrom(...listFieldOps(field)),
          }),
        );
      fc.assert(
        fc.property(arbitrary, ({ filter, target }) => {
          const converted = convertFilter(filter, target);
          if (target === filter.op) {
            expect(converted).toBe(filter);
          }
          if (converted === null) {
            return;
          }
          expect(converted.field).toBe(filter.field);
          expect(converted.op).toBe(target);
          expect(Object.keys(converted).sort()).toEqual(
            ["field", "op", ...VALUE_KEYS[getFilterValueType(target)]].sort(),
          );
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "a list survives a trip through another list operator, and a value a trip through a pair",
    () => {
      const lists = fc
        .constantFrom(...listFieldOpPairs(["in"]))
        .chain(([field]) => arbitraryFilterOf(field, "in"));
      const values = fc
        .constantFrom(...listFieldOpPairs(["eq"]))
        .chain(([field]) => arbitraryFilterOf(field, "eq"));
      fc.assert(
        fc.property(lists, values, (filter, equals) => {
          const anyOf = filter as ListFilter;
          const viaNone = convertFilter(anyOf, "none_of");
          expect(viaNone && convertFilter(viaNone, "in")).toEqual(anyOf);
          const present = anyOf.values.filter((value) => value !== null);
          const viaAll = convertFilter(anyOf, "all_of");
          expect(viaAll && convertFilter(viaAll, "in")).toEqual(
            present.length > 0 ? { ...anyOf, values: present } : null,
          );
          const viaPair = convertFilter(equals, "between");
          expect(viaPair && convertFilter(viaPair, "eq")).toEqual(equals);
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "a bound reads back as the value it was made from",
    () => {
      const finite = fc
        .double({ noNaN: true, noDefaultInfinity: true })
        .filter((value) => !Object.is(value, -0));
      const cents = fc.integer({ min: -(10 ** 15 - 1), max: 10 ** 15 - 1 });
      fc.assert(
        fc.property(
          arbitraryDay,
          fc.boolean(),
          finite,
          cents,
          (day, end, value, amount) => {
            expect(
              fromDayBound(`${day}T${end ? "23:59:59" : "00:00:00"}Z`),
            ).toBe(day);
            expect(fromNumberBound(RATE, toNumberBound(RATE, value))).toBe(
              value,
            );
            expect(fromNumberBound(SIZE, toNumberBound(SIZE, value))).toBe(
              Math.round(value) || 0,
            );
            expect(
              fromNumberBound(PRICE, toNumberBound(PRICE, amount / 100)),
            ).toBe(amount / 100);
          },
        ),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});
