import { describe, expect, test } from "bun:test";

import { listGridCapabilities } from "./capabilities.ts";
import type { BaseGridDef } from "./grid-def.ts";
import { defaultQuery } from "./query-actions.ts";

const DEF: BaseGridDef = {
  id: "groups",
  fields: [
    { key: "id", label: "ID", type: "text", sortable: true },
    { key: "note", label: "Note", type: "text", nullable: true },
    {
      key: "status",
      label: "Status",
      type: "enum",
      options: [{ value: "open", label: "Open" }],
    },
  ],
  filters: ["status"],
  defaultSort: [{ field: "id", direction: "asc" }],
};

describe("a grouping field outside the grid's filters", () => {
  const capabilities = listGridCapabilities(DEF, true);
  const base = defaultQuery(DEF);

  test("takes the filters its groups open with, and no other", () => {
    expect(capabilities.filterOps).not.toHaveProperty("note");
    for (const filter of [
      { field: "note", op: "eq" as const, value: "x" },
      { field: "note", op: "blank" as const },
    ]) {
      expect(capabilities.allows({ ...base, filters: [filter] })).toBe(true);
    }
    expect(
      capabilities.allows({
        ...base,
        filters: [{ field: "note", op: "contains", value: "x" }],
      }),
    ).toBe(false);
  });
});
