import { describe, expect, test } from "bun:test";

import {
  listFilterDefOps,
  listFilterDefs,
  listSortDefs,
  resolveFilterField,
  type FilterDef,
} from "./filter-defs.ts";
import { TEST_DEF } from "./grid-def.fixture.ts";
import type { BaseGridDef } from "./grid-def.ts";

const MARKED: BaseGridDef = {
  ...TEST_DEF,
  fields: TEST_DEF.fields.map((field) => ({
    ...field,
    sortable: ["total", "created_at", "name"].includes(field.key),
    filterable: ["status", "created_at"].includes(field.key),
  })),
};

describe("filter defs", () => {
  test("the provider's defs win, in their order, and a def naming no field is dropped", () => {
    const filters: FilterDef[] = [
      { name: "region", type: "choice", label: "Area" },
      { name: "gone", type: "text", label: "Gone" },
      { name: "status", type: "choice", label: "State", initialHidden: true },
    ];
    expect(listFilterDefs(MARKED, filters).map((item) => item.name)).toEqual([
      "region",
      "status",
    ]);
  });

  test("without defs, each filterable field is one, in the def's order, typed by its filter type", () => {
    expect(listFilterDefs(MARKED, [])).toEqual([
      { name: "created_at", type: "date", label: "Created" },
      { name: "status", type: "choice", label: "Status" },
    ]);
    expect(listFilterDefs(TEST_DEF, [])).toEqual([]);
  });

  test("a fixed operator is the only one offered, and none when the grid does not allow it", () => {
    const def: FilterDef = {
      name: "total",
      type: "number",
      label: "Total",
      operator: "between",
    };
    expect(listFilterDefOps(["equals", "between"], def)).toEqual(["between"]);
    expect(listFilterDefOps(["equals"], def)).toEqual([]);
    expect(
      listFilterDefOps(["equals", "between"], { ...def, operator: undefined }),
    ).toEqual(["equals", "between"]);
  });

  test("the def's label and items replace the field's", () => {
    const [region] = TEST_DEF.fields.filter((field) => field.key === "region");
    const items = [{ value: "north", label: "Up north" }];
    expect(
      resolveFilterField(region, {
        name: "region",
        type: "choice",
        label: "Area",
        items,
      }),
    ).toMatchObject({ key: "region", label: "Area", options: items });
  });
});

describe("sort defs", () => {
  test("the provider's defs win; without them each sortable field is one, typed for its directions", () => {
    expect(
      listSortDefs(MARKED, [
        { name: "total", label: "Amount", type: "number" },
      ]),
    ).toEqual([{ name: "total", label: "Amount", type: "number" }]);
    expect(listSortDefs(MARKED, [])).toEqual([
      { name: "created_at", label: "Created", type: "date" },
      { name: "total", label: "Total", type: "number" },
      { name: "name", label: "Name", type: "text" },
    ]);
  });
});
