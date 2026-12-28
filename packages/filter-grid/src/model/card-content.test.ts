import { describe, expect, test } from "bun:test";

import { resolveCardContent, type CardContentOptions } from "./card-content.ts";
import type { BaseGridDef } from "./grid-def.ts";

const DEF: BaseGridDef = {
  id: "orders",
  defaultSort: [{ field: "id", direction: "asc" }],
  fields: [
    { key: "id", label: "ID", type: "id", hidden: true },
    { key: "number", label: "Number", type: "integer" },
    { key: "status", label: "Status", type: "text" },
    { key: "name", label: "Name", type: "text" },
    { key: "total", label: "Total", type: "money" },
  ],
};

function read(options?: CardContentOptions) {
  const { title, badge, details } = resolveCardContent(DEF, options);
  return [title.key, badge?.key ?? null, details.map((field) => field.key)];
}

describe("what a card holds", () => {
  test("with nothing given, the first visible field and then the others, with no badge", () => {
    expect(read()).toEqual(["number", null, ["status", "name", "total"]]);
  });

  test("the title and the badge are not repeated among the details", () => {
    expect(read({ titleField: "name", badgeField: "status" })).toEqual([
      "name",
      "status",
      ["number", "total"],
    ]);
  });

  test("given details are kept as given, hidden ones too, and a limit holds the chosen ones", () => {
    expect(read({ detailFields: ["total", "id"] })).toEqual([
      "number",
      null,
      ["total", "id"],
    ]);
    expect(read({ detailLimit: 2 })).toEqual([
      "number",
      null,
      ["status", "name"],
    ]);
    expect(read({ detailFields: [] })).toEqual(["number", null, []]);
  });

  test("a field the def does not have counts as not given", () => {
    expect(
      read({ titleField: "gone", badgeField: "gone", detailFields: ["gone"] }),
    ).toEqual(["number", null, []]);
  });

  test("a def that hides every field still has a title", () => {
    const hidden = DEF.fields.map((field) => ({ ...field, hidden: true }));
    const { title, details } = resolveCardContent({ ...DEF, fields: hidden });
    expect([title.key, details]).toEqual(["id", []]);
  });
});
