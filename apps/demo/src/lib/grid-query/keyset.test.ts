import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import {
  createConditionTest,
  defaultQuery,
  sortRows,
  type BaseGridDef,
  type GridRow,
  type QueryState,
  buildRowsQuery,
  encodeCursor,
  toNextCursor,
} from "@kikstart/filter-grid";
import { buildKeysetCondition, expandRow } from "./keyset";

const FC_RUNS = Number(process.env.FC_RUNS ?? 0);
const FC_PARAMS = FC_RUNS > 0 ? { numRuns: FC_RUNS } : {};
const FC_TIMEOUT = FC_RUNS > 0 ? 600_000 : 5_000;

const DEF: BaseGridDef = {
  id: "keyset",
  sorts: ["id", "a", "b"],
  fields: [
    { key: "id", label: "Id", type: "integer" },
    { key: "a", label: "A", type: "integer" },
    { key: "b", label: "B", type: "integer" },
  ],
  defaultSort: [{ field: "a", direction: "asc" }],
};

function sorted(sort: QueryState["sort"], cursor: string | null): QueryState {
  return { ...defaultQuery(DEF), sort, cursor };
}

describe("the keyset condition", () => {
  test("is the cursor condition of core's rows query on a server grid", () => {
    const query = sorted(
      [{ field: "a", direction: "asc" }],
      encodeCursor(["5", "9"]),
    );
    const read = buildRowsQuery(DEF, query, 10, buildKeysetCondition);
    expect(read.after).toEqual(buildKeysetCondition(DEF, query));
    expect(read.after).toMatchObject({ type: "row", fields: ["a", "id"] });
  });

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
          const test = createConditionTest(
            DEF.fields,
            keyset?.type === "row" ? expandRow(keyset) : keyset!,
          );
          expect(rows.filter(test)).toEqual(rows.slice(index + 1));
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});
