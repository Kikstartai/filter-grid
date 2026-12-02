import { describe, expect, test } from "bun:test";

import { CELL_TEXT_MAX_LENGTH, validateCellValue } from "./cell-validate.ts";
import type { GridValue } from "./grid-def.ts";
import { editField } from "./edit.fixture.ts";

function code(key: string, value: GridValue): string | null {
  return validateCellValue(editField(key), value)?.code ?? null;
}

describe("checking a cell value", () => {
  test("an empty value passes only where the field may be empty", () => {
    expect(code("note", null)).toBeNull();
    expect(code("note", "")).toBeNull();
    expect(code("points", "")).toBe("wrong_type");
    expect(code("due", "")).toBe("wrong_type");
    expect(code("title", null)).toBe("required");
    expect(code("title", "")).toBe("required");
    expect(code("budget", null)).toBe("required");
    expect(code("tags", [])).toBeNull();
    expect(code("tags", null)).toBe("required");
  });

  test("each type takes only values of its own type", () => {
    expect(code("title", "Hello")).toBeNull();
    expect(code("title", 4)).toBe("wrong_type");
    expect(code("points", 4)).toBeNull();
    expect(code("points", 4.5)).toBe("wrong_type");
    expect(code("points", "4")).toBe("wrong_type");
    expect(code("ratio", 4.5)).toBeNull();
    expect(code("ratio", Number.NaN)).toBe("wrong_type");
    expect(code("budget", 116000)).toBeNull();
    expect(code("budget", 1160.5)).toBe("wrong_type");
    expect(code("done", true)).toBeNull();
    expect(code("done", "yes")).toBe("wrong_type");
    expect(code("due", "2026-03-04")).toBeNull();
    expect(code("due", "2026-02-30")).toBe("wrong_type");
    expect(code("due", "0000-01-01")).toBe("wrong_type");
    expect(code("due", "2024-02-29")).toBeNull();
    expect(code("due", "04/03/2026")).toBe("wrong_type");
    expect(code("seen_at", "2026-03-04T10:30:00.000Z")).toBeNull();
    expect(code("seen_at", "soon")).toBe("wrong_type");
    expect(code("seen_at", "1")).toBe("wrong_type");
    expect(code("id", "0b0e7a52-7f0c-4c5e-9b8c-2f8f1f1f1f1f")).toBeNull();
    expect(code("id", "seven")).toBe("wrong_type");
  });

  test("an option field takes only one of its options", () => {
    expect(code("status", "open")).toBeNull();
    expect(code("status", "Open")).toBe("not_an_option");
    expect(code("status", 1)).toBe("wrong_type");
  });

  test("an array is checked item by item, for repeats and against maxValues", () => {
    expect(code("tags", ["bug", "ui"])).toBeNull();
    expect(code("tags", ["bug", "nope"])).toBe("not_an_option");
    expect(code("tags", ["bug", "bug"])).toBe("repeated_value");
    expect(code("tags", "bug")).toBe("wrong_type");
    expect(
      validateCellValue(editField("tags"), ["bug", "ui", "api", "docs"]),
    ).toEqual({ code: "too_many_values", params: { field: "tags", max: 3 } });
  });

  test("text has a length limit and takes no NUL", () => {
    expect(code("title", "a".repeat(CELL_TEXT_MAX_LENGTH))).toBeNull();
    expect(
      validateCellValue(
        editField("title"),
        "a".repeat(CELL_TEXT_MAX_LENGTH + 1),
      ),
    ).toEqual({
      code: "too_long",
      params: { field: "title", max: CELL_TEXT_MAX_LENGTH },
    });
    expect(code("title", "a\u0000b")).toBe("wrong_type");
  });
});
