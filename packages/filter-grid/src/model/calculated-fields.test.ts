import { describe, expect, test } from "bun:test";

import EN from "../messages/en.json" with { type: "json" };
import { listEditableFields } from "./edits.ts";
import { getFieldValue } from "./field-value.ts";
import { TEST_DEF } from "./grid-def.fixture.ts";
import { validateGridDef } from "./grid-def-validate.ts";
import {
  listReadFields,
  type BaseFieldDef,
  type BaseGridDef,
} from "./grid-def.ts";
import { encodeMemoryExport } from "./memory-source.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";
import { defaultQuery } from "./query-actions.ts";

const VALUE: BaseFieldDef = {
  key: "value",
  label: "Value",
  type: "money",
  expression: "[total] * [number]",
};

const DEF: BaseGridDef = { ...TEST_DEF, fields: [...TEST_DEF.fields, VALUE] };

function withField(patch: Partial<BaseFieldDef>): BaseGridDef {
  return { ...DEF, fields: [...TEST_DEF.fields, { ...VALUE, ...patch }] };
}

function problemOf(code: string, field = "value", params = {}) {
  return { code, params: { grid: "things", field, ...params } };
}

describe("a calculated field in a def", () => {
  test("is accepted when it is a number worked out from stored number fields", () => {
    expect(validateGridDef(DEF)).toBeNull();
    expect(
      validateGridDef(
        withField({ type: "integer", expression: "-([total] + 1) / 2" }),
      ),
    ).toBeNull();
  });

  test("is refused when its expression does not parse or its type is not a number", () => {
    for (const patch of [
      { expression: "[total] *" },
      { expression: "round([total])" },
      { expression: "" },
      { type: "text" as const },
      { type: "date" as const },
    ]) {
      expect(validateGridDef(withField(patch))).toEqual(
        problemOf("invalid_expression"),
      );
    }
  });

  test("is refused when it names an unknown, non-number or calculated field", () => {
    for (const operand of ["missing", "name", "status", "created_at", "id"]) {
      expect(
        validateGridDef(withField({ expression: `[total] + [${operand}]` })),
      ).toEqual(problemOf("invalid_expression_field", "value", { operand }));
    }
    const chained: BaseGridDef = {
      ...DEF,
      fields: [
        ...DEF.fields,
        { ...VALUE, key: "twice", expression: "[value] * 2" },
      ],
    };
    expect(validateGridDef(chained)).toEqual(
      problemOf("invalid_expression_field", "twice", { operand: "value" }),
    );
    expect(validateGridDef(withField({ expression: "[value] + 1" }))).toEqual(
      problemOf("invalid_expression_field", "value", { operand: "value" }),
    );
  });

  test("is refused wherever the def would query it", () => {
    const named: Partial<BaseGridDef>[] = [
      { filters: ["value"] },
      { filters: [{ field: "value", shown: true }] },
      { sorts: ["value"] },
      { groups: ["value"] },
      { totalFields: ["value"] },
      { searchFields: ["value"] },
      { defaultSort: [{ field: "value", direction: "asc" }] },
      { laneField: "value" },
      { reorderField: "value" },
      { key: "value" },
      {
        views: [
          {
            id: "big",
            label: "Big",
            filters: [{ field: "value", op: "gt", value: "1" }],
          },
        ],
      },
      {
        views: [
          {
            id: "top",
            label: "Top",
            sort: [{ field: "value", direction: "desc" }],
          },
        ],
      },
    ];
    for (const patch of named) {
      expect(validateGridDef({ ...DEF, ...patch })).toEqual(
        problemOf("invalid_calculated_field"),
      );
    }
    expect(
      validateGridDef({ ...DEF, panel: [{ fields: ["total", "value"] }] }),
    ).toBeNull();
  });

  test("is refused as the row key the def falls back to", () => {
    const def: BaseGridDef = {
      ...DEF,
      fields: [
        ...TEST_DEF.fields.filter((field) => field.key !== "id"),
        { ...VALUE, key: "id" },
      ],
    };
    expect(validateGridDef(def)).toEqual(
      problemOf("invalid_calculated_field", "id"),
    );
  });

  test("is refused when its expression is not text, and never read as one", () => {
    for (const expression of [null, 42, ["[total]"]]) {
      const def = withField({ expression: expression as unknown as string });
      expect(validateGridDef(def)).toEqual(problemOf("invalid_expression"));
      expect(() =>
        getFieldValue(def.fields.at(-1)!, { total: 1 }),
      ).not.toThrow();
    }
  });

  test("has a message for each refusal", () => {
    for (const code of [
      "invalid_expression",
      "invalid_expression_field",
      "invalid_calculated_field",
    ]) {
      expect(Object.keys(EN.errors)).toContain(code);
    }
  });

  test("is never read, matched, sorted or edited", () => {
    expect(listReadFields(DEF).map((field) => field.key)).not.toContain(
      "value",
    );
    const { capabilities } = createMemoryDataSource(DEF, []);
    expect(capabilities.sortFields).not.toContain("value");
    expect(Object.keys(capabilities.filterOps)).not.toContain("value");
    expect(listEditableFields(DEF, ["name", "value", "total"])).toEqual([
      "name",
      "total",
    ]);
  });

  test("is written to the memory source's export as its worked-out value", () => {
    const rows = [
      { id: "a", number: 3, total: "250", name: "Lamp", created_at: "" },
      { id: "b", number: null, total: 4, name: "Desk", created_at: "" },
    ];
    const csv = encodeMemoryExport(DEF, rows, defaultQuery(DEF), [
      "name",
      "value",
    ]);
    expect(csv.split("\r\n")).toEqual([
      '\uFEFF"Name","Value"',
      '"Desk",',
      '"Lamp",7.50',
      "",
    ]);
  });
});
