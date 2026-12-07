import { offerAll } from "./grid-def.fixture.ts";
import { describe, expect, test } from "bun:test";

import type { BaseFieldDef, BaseGridDef } from "./grid-def.ts";
import { TEST_DEF } from "./grid-def.fixture.ts";
import { listGridCapabilities } from "./capabilities.ts";
import { createGridSource } from "./data-source.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";
import { isLiteralOp, listFieldOps, type FilterOp } from "./operators.ts";
import {
  applyAction,
  defaultQuery,
  explainUnavailable,
  listAvailability,
  lockAvailability,
  type Availability,
} from "./query-actions.ts";
import type { QueryState } from "./query-state.ts";

const FIELDS: BaseFieldDef[] = [
  { key: "id", label: "ID", type: "id" },
  { key: "title", label: "Title", type: "text" },
  { key: "code", label: "Code", type: "text", nullable: true },
  { key: "amount", label: "Amount", type: "money" },
  { key: "created_at", label: "Created", type: "datetime" },
  {
    key: "status",
    label: "Status",
    type: "enum",
    nullable: true,
    options: [
      { value: "open", label: "Open" },
      { value: "done", label: "Done" },
    ],
  },
  { key: "tags", label: "Tags", type: "array", nullable: true },
];

const DEF: BaseGridDef = offerAll({
  id: "server",
  fields: FIELDS,
  defaultSort: [{ field: "created_at", direction: "desc" }],
  searchFields: ["title"],
  totalFields: ["amount"],
});

const CAPABILITIES = listGridCapabilities(DEF);

function isAvailableOp(
  availability: Availability,
  key: string,
  op: FilterOp,
): boolean | undefined {
  return availability.filters[key]?.find((entry) => entry.op === op)?.available;
}

describe("a server grid", () => {
  const base = defaultQuery(DEF);
  const availability = listAvailability(DEF, base, CAPABILITIES);

  test("every field offers every operator its filter type takes, negations included", () => {
    for (const field of FIELDS) {
      for (const op of listFieldOps(field)) {
        if (isLiteralOp(field, op)) {
          continue;
        }
        expect([
          field.key,
          op,
          isAvailableOp(availability, field.key, op),
        ]).toEqual([field.key, op, true]);
      }
    }
  });

  test("Match any, the search and two levels of grouping are available", () => {
    const two = applyAction(
      DEF,
      applyAction(
        DEF,
        base,
        {
          type: "setFilter",
          filter: { field: "title", op: "not_contains", value: "x" },
        },
        CAPABILITIES,
      ),
      {
        type: "setFilter",
        filter: { field: "amount", op: "not_between", min: "1", max: "2" },
      },
      CAPABILITIES,
    );
    const shown = listAvailability(DEF, two, CAPABILITIES);
    expect(shown.combineOr).toBe(true);
    expect(shown.search).toBe(true);
    expect(shown.groups).toEqual(["title", "code", "status"]);
    const grouped = applyAction(
      DEF,
      applyAction(
        DEF,
        two,
        { type: "setCombine", combine: "or" },
        CAPABILITIES,
      ),
      { type: "setGroup", field: "status" },
      CAPABILITIES,
    );
    expect(grouped.combine).toBe("or");
    expect(
      applyAction(
        DEF,
        grouped,
        { type: "setSubgroup", field: "code", level: 1 },
        CAPABILITIES,
      ).group,
    ).toEqual(["status", "code"]);
  });

  test("every column but a list sorts, blank or not, the key is a then-by too, and the sort limit holds", () => {
    expect(availability.sorts).toEqual([
      "id",
      "title",
      "code",
      "amount",
      "created_at",
      "status",
    ]);
    expect(CAPABILITIES.thenByFields).toContain("id");
    const mixed: QueryState = {
      ...base,
      sort: [
        { field: "title", direction: "asc" },
        { field: "amount", direction: "desc" },
      ],
    };
    expect(CAPABILITIES.allows(mixed)).toBe(true);
    const full: QueryState = {
      ...base,
      sort: [
        { field: "title", direction: "asc" },
        { field: "amount", direction: "asc" },
        { field: "created_at", direction: "asc" },
      ],
    };
    expect(
      explainUnavailable(full, { type: "thenBy", field: "code" }).code,
    ).toBe("sort_limit");
  });

  test("a search keeps the sort", () => {
    const sorted: QueryState = {
      ...base,
      sort: [{ field: "amount", direction: "asc" }],
    };
    const searched = applyAction(
      DEF,
      sorted,
      { type: "setSearch", value: "abc" },
      CAPABILITIES,
    );
    expect(searched.search).toBe("abc");
    expect(searched.sort).toEqual(sorted.sort);
  });

  test("without a groups function grouping is absent, and a grouped URL falls back", () => {
    const rowsOnly = createGridSource(DEF, {
      rows: async () => ({ rows: [], nextCursor: null }),
    });
    expect(rowsOnly.capabilities.groupFields).toEqual([]);
    expect(listAvailability(DEF, base, rowsOnly.capabilities).groups).toEqual(
      [],
    );
    expect(rowsOnly.capabilities.allows({ ...base, group: ["status"] })).toBe(
      false,
    );
    expect(rowsOnly.features).toMatchObject({
      count: false,
      totals: false,
      facets: false,
      groups: false,
      export: false,
    });
  });
});

describe("a client grid", () => {
  test("allows every operation and sorts every column but a list, as a server grid does", () => {
    const source = createMemoryDataSource(DEF, []);
    const availability = listAvailability(
      DEF,
      defaultQuery(DEF),
      source.capabilities,
    );
    expect(availability.combineOr).toBe(true);
    expect(availability.sorts).toEqual(
      FIELDS.filter((field) => field.type !== "array").map(
        (field) => field.key,
      ),
    );
    expect(availability.filters.code.every((entry) => entry.available)).toBe(
      true,
    );
  });
});

describe("Edit mode", () => {
  test("every query control is unavailable with the edit_mode reason", () => {
    const source = createMemoryDataSource(TEST_DEF, []);
    const query = defaultQuery(TEST_DEF);
    const open = listAvailability(TEST_DEF, query, source.capabilities);
    const locked = lockAvailability(open);
    const entries = Object.values(locked.filters).flat();
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.every((entry) => !entry.available)).toBe(true);
    expect(entries.every((entry) => entry.reason?.code === "edit_mode")).toBe(
      true,
    );
    expect(locked).toMatchObject({
      sorts: [],
      thenBy: [],
      groups: [],
      subgroups: [],
      combineOr: false,
      search: false,
    });
    for (const target of [
      { type: "search" },
      { type: "sort", field: TEST_DEF.defaultSort[0].field },
      { type: "combine" },
    ] as const) {
      expect(explainUnavailable(query, target, true).code).toBe("edit_mode");
    }
  });
});
