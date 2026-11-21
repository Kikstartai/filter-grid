import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import type { BaseFieldDef, GridRow, SortState } from "./grid-def.ts";
import {
  arbitraryRows,
  FC_PARAMS,
  FC_TIMEOUT,
  getWideField,
  WIDE_DEF,
} from "./query.fixture.ts";
import { sortRows, toComparable } from "./sort-rows.ts";

const SORT_KEYS = WIDE_DEF.fields.map((field) => field.key);

const arbitrarySort: fc.Arbitrary<SortState> = fc.record({
  field: fc.constantFrom(...SORT_KEYS),
  direction: fc.constantFrom("asc" as const, "desc" as const),
});

const arbitraryThenBy = fc.uniqueArray(arbitrarySort, {
  maxLength: 2,
  selector: (sort) => sort.field,
});

function listIds(rows: GridRow[]): string[] {
  return rows.map((row) => String(row.id));
}

function compareNullsLast(
  a: string | number | null,
  b: string | number | null,
): number {
  if (a === b) {
    return 0;
  }
  if (a === null) {
    return 1;
  }
  if (b === null) {
    return -1;
  }
  return a < b ? -1 : 1;
}

describe("sort rows properties", () => {
  test(
    "the sorted rows are the same rows, and sorting them again changes nothing",
    () => {
      fc.assert(
        fc.property(
          arbitraryRows,
          arbitrarySort,
          arbitraryThenBy,
          (rows, sort, thenBy) => {
            const sorted = sortRows(WIDE_DEF, rows, [sort, ...thenBy]);
            expect([...listIds(sorted)].sort()).toEqual(
              [...listIds(rows)].sort(),
            );
            expect(sortRows(WIDE_DEF, sorted, [sort, ...thenBy])).toEqual(
              sorted,
            );
          },
        ),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "the order the rows arrive in does not change the order they leave in",
    () => {
      const arbitrary = arbitraryRows.chain((rows) =>
        fc.tuple(
          fc.constant(rows),
          fc.shuffledSubarray(rows, { minLength: rows.length }),
        ),
      );
      fc.assert(
        fc.property(
          arbitrary,
          arbitrarySort,
          arbitraryThenBy,
          ([rows, shuffled], sort, thenBy) => {
            expect(
              listIds(sortRows(WIDE_DEF, shuffled, [sort, ...thenBy])),
            ).toEqual(listIds(sortRows(WIDE_DEF, rows, [sort, ...thenBy])));
          },
        ),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "descending is ascending reversed",
    () => {
      fc.assert(
        fc.property(
          arbitraryRows,
          fc.constantFrom(...SORT_KEYS),
          (rows, field) => {
            const asc = sortRows(WIDE_DEF, rows, [{ field, direction: "asc" }]);
            const desc = sortRows(WIDE_DEF, rows, [
              { field, direction: "desc" },
            ]);
            expect(listIds(desc)).toEqual(listIds(asc).reverse());
          },
        ),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "ascending, each row's value is at most the next one's, with blanks last",
    () => {
      fc.assert(
        fc.property(
          arbitraryRows,
          fc.constantFrom(...SORT_KEYS),
          (rows, key) => {
            const field = getWideField(key);
            const values = sortRows(WIDE_DEF, rows, [
              { field: key, direction: "asc" },
            ]).map((row) => toComparable(field, row[key] ?? null));
            for (let at = 1; at < values.length; at++) {
              expect(
                compareNullsLast(values[at - 1], values[at]),
              ).toBeLessThanOrEqual(0);
            }
          },
        ),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});

describe("the value a row sorts by", () => {
  const field = (type: BaseFieldDef["type"]): BaseFieldDef => ({
    key: "k",
    label: "K",
    type,
  });

  test("a number reads as a number, a date as its instant, text and lists in lower case", () => {
    expect(toComparable(field("money"), "1250")).toBe(1250);
    expect(toComparable(field("decimal"), 2.5)).toBe(2.5);
    expect(toComparable(field("date"), "2026-03-01")).toBe(
      Date.UTC(2026, 2, 1),
    );
    expect(toComparable(field("text"), "Acme")).toBe("acme");
    expect(toComparable(field("array"), ["B", "a"])).toBe("b a");
  });

  test("a missing or empty value is blank", () => {
    expect(toComparable(field("text"), null)).toBeNull();
    expect(toComparable(field("integer"), "")).toBeNull();
  });

  test("a sort by an unknown field leaves the rows as they came", () => {
    const rows: GridRow[] = [{ id: "b" }, { id: "a" }];
    expect(
      sortRows(WIDE_DEF, rows, [{ field: "missing", direction: "asc" }]),
    ).toBe(rows);
  });

  test("a value that reads as no date sorts as blank, whatever order the rows came in", () => {
    const rows: GridRow[] = [
      { id: "a", created_at: "2026-01-02" },
      { id: "b", created_at: "junk" },
      { id: "c", created_at: "2026-01-01" },
    ];
    const sort: SortState[] = [{ field: "created_at", direction: "asc" }];
    expect(listIds(sortRows(WIDE_DEF, rows, sort))).toEqual(["c", "a", "b"]);
    expect(listIds(sortRows(WIDE_DEF, [...rows].reverse(), sort))).toEqual([
      "c",
      "a",
      "b",
    ]);
  });
});

const arbitraryJunkRows = arbitraryRows.chain((rows) =>
  fc.tuple(
    ...rows.map((row) =>
      fc
        .record({
          number: fc.constantFrom("junk", "1e", "", "12"),
          created_at: fc.constantFrom("junk", "2026-13-45", "2026-01-01"),
        })
        .chain((junk) =>
          fc.boolean().map((spoil) => (spoil ? { ...row, ...junk } : row)),
        ),
    ),
  ),
);

describe("sort rows over unreadable values", () => {
  test(
    "rows holding values that read as no number or date still sort the same whatever order they came in",
    () => {
      const arbitrary = arbitraryJunkRows.chain((rows) =>
        fc.tuple(
          fc.constant(rows),
          fc.shuffledSubarray(rows, { minLength: rows.length }),
        ),
      );
      fc.assert(
        fc.property(
          arbitrary,
          fc.constantFrom("number", "created_at"),
          fc.constantFrom("asc" as const, "desc" as const),
          ([rows, shuffled], field, direction) => {
            const sort = [{ field, direction }];
            expect(listIds(sortRows(WIDE_DEF, shuffled, sort))).toEqual(
              listIds(sortRows(WIDE_DEF, rows, sort)),
            );
          },
        ),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});
