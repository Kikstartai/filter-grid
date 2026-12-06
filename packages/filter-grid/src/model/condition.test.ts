import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import {
  buildFilterCondition,
  buildKeysetCondition,
  buildQueryCondition,
} from "./condition.ts";
import type { BaseFieldDef, BaseGridDef, GridRow } from "./grid-def.ts";
import { createConditionTest } from "./match-row.ts";
import { encodeCursor, toNextCursor } from "./paging.ts";
import { defaultQuery } from "./query-actions.ts";
import type { QueryState } from "./query-state.ts";
import { FC_PARAMS, FC_TIMEOUT } from "./query.fixture.ts";
import { sortRows } from "./sort-rows.ts";

const DEF: BaseGridDef = {
  id: "keyset",
  fields: [
    { key: "id", label: "Id", type: "integer", sortable: true },
    { key: "a", label: "A", type: "integer", sortable: true },
    { key: "b", label: "B", type: "integer", sortable: true },
  ],
  defaultSort: [{ field: "a", direction: "asc" }],
};

const NOTE: BaseFieldDef = {
  key: "note",
  label: "Note",
  type: "text",
  nullable: true,
};

const TAGS: BaseFieldDef = {
  key: "tags",
  label: "Tags",
  type: "array",
  nullable: true,
};

function sorted(sort: QueryState["sort"], cursor: string | null): QueryState {
  return { ...defaultQuery(DEF), sort, cursor };
}

describe("the keyset condition", () => {
  test("is none without a cursor", () => {
    expect(
      buildKeysetCondition(
        DEF,
        sorted([{ field: "a", direction: "asc" }], null),
      ),
    ).toBeNull();
  });

  test("keys that run one way compare as a row, ending on the key", () => {
    const query = sorted(
      [{ field: "a", direction: "desc" }],
      encodeCursor(["5", "9"]),
    );
    expect(buildKeysetCondition(DEF, query)).toEqual({
      type: "row",
      fields: ["a", "id"],
      op: "lt",
      values: ["5", "9"],
    });
  });

  test("mixed directions are spelled out behind a bound on the first key", () => {
    const query = sorted(
      [
        { field: "a", direction: "asc" },
        { field: "b", direction: "desc" },
      ],
      encodeCursor(["5", "7", "9"]),
    );
    expect(buildKeysetCondition(DEF, query)).toEqual({
      type: "and",
      conditions: [
        { type: "compare", field: "a", op: "gte", value: "5" },
        {
          type: "or",
          conditions: [
            { type: "compare", field: "a", op: "gt", value: "5" },
            {
              type: "and",
              conditions: [
                { type: "compare", field: "a", op: "eq", value: "5" },
                {
                  type: "or",
                  conditions: [
                    { type: "compare", field: "b", op: "lt", value: "7" },
                    {
                      type: "and",
                      conditions: [
                        { type: "compare", field: "b", op: "eq", value: "7" },
                        { type: "compare", field: "id", op: "gt", value: "9" },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
  });

  test("a cursor with the wrong number of parts, or a part the source refuses, is invalid", () => {
    const sort: QueryState["sort"] = [{ field: "a", direction: "asc" }];
    expect(() =>
      buildKeysetCondition(DEF, sorted(sort, encodeCursor(["5"]))),
    ).toThrow("invalid_cursor");
    expect(() =>
      buildKeysetCondition(DEF, sorted(sort, encodeCursor(["five", "9"]))),
    ).toThrow("invalid_cursor");
    expect(() =>
      buildKeysetCondition(DEF, sorted(sort, encodeCursor([null, "9"]))),
    ).toThrow("invalid_cursor");
  });

  test(
    "keeps exactly the rows after the cursor's row in the sorted order",
    () => {
      const direction = fc.constantFrom("asc" as const, "desc" as const);
      const arbitrary = fc.record({
        values: fc.uniqueArray(
          fc.record({
            id: fc.integer({ min: 1, max: 40 }),
            a: fc.integer({ min: 0, max: 3 }),
            b: fc.integer({ min: 0, max: 3 }),
          }),
          { minLength: 1, maxLength: 12, selector: (row) => row.id },
        ),
        first: direction,
        then: fc.option(direction),
        at: fc.nat(),
      });
      fc.assert(
        fc.property(arbitrary, ({ values, first, then, at }) => {
          const sort: QueryState["sort"] = [
            { field: "a", direction: first },
            ...(then === null ? [] : [{ field: "b", direction: then }]),
          ];
          const rows: GridRow[] = sortRows(DEF, values, sort);
          const index = at % rows.length;
          const query = sorted(sort, null);
          const cursor = toNextCursor(DEF, query, rows[index]);
          const keyset = buildKeysetCondition(DEF, { ...query, cursor });
          const test = createConditionTest(DEF.fields, keyset!);
          expect(rows.filter(test)).toEqual(rows.slice(index + 1));
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});

describe("the filter condition", () => {
  test("blank on a text is no value or the empty text, and on a list no value or no items", () => {
    expect(buildFilterCondition(NOTE, { field: "note", op: "blank" })).toEqual({
      type: "or",
      conditions: [
        { type: "null", field: "note" },
        { type: "compare", field: "note", op: "eq", value: "" },
      ],
    });
    expect(buildFilterCondition(TAGS, { field: "tags", op: "blank" })).toEqual({
      type: "or",
      conditions: [
        { type: "null", field: "tags" },
        { type: "empty", field: "tags" },
      ],
    });
  });

  test("none of keeps a missing value on a field that may be blank, and excluding blank drops only the empty list beyond it", () => {
    expect(
      buildFilterCondition(TAGS, {
        field: "tags",
        op: "none_of",
        values: ["red"],
      }),
    ).toEqual({
      type: "or",
      conditions: [
        {
          type: "not",
          condition: { type: "has_any", field: "tags", values: ["red"] },
        },
        { type: "null", field: "tags" },
      ],
    });
    expect(
      buildFilterCondition(TAGS, {
        field: "tags",
        op: "none_of",
        values: ["red", null],
      }),
    ).toEqual({
      type: "and",
      conditions: [
        {
          type: "not",
          condition: { type: "has_any", field: "tags", values: ["red"] },
        },
        { type: "not", condition: { type: "empty", field: "tags" } },
      ],
    });
  });

  test("a filter on a field the grid lacks matches no row", () => {
    expect(
      buildQueryCondition(DEF, {
        ...defaultQuery(DEF),
        filters: [{ field: "missing", op: "blank" }],
      }),
    ).toEqual({ type: "or", conditions: [] });
  });
});
