import { describe, expect, test } from "bun:test";

import { formatMessage, formatProblem } from "@kikstart/filter-grid/messages";

const one = { count: 1 };
const many = { count: 3 };

function problem(code: string, max: number): string {
  return formatProblem(undefined, "en", {
    code,
    params: { field: "title", max },
  });
}

describe("the edit messages agree with their count", () => {
  test("the unsaved-changes prompt, for one change and for many", () => {
    expect(formatMessage(undefined, "en", "edit-prompt-title", one)).toBe(
      "You have 1 unsaved change",
    );
    expect(formatMessage(undefined, "en", "edit-prompt-body", one)).toBe(
      "Save it, discard it, or keep editing.",
    );
    expect(formatMessage(undefined, "en", "edit-prompt-title", many)).toBe(
      "You have 3 unsaved changes",
    );
    expect(formatMessage(undefined, "en", "edit-prompt-body", many)).toBe(
      "Save them, discard them, or keep editing.",
    );
  });

  test("the edit bar's count and the reasons Save is unavailable", () => {
    expect(formatMessage(undefined, "en", "edit-changes", one)).toBe(
      "1 change",
    );
    expect(formatMessage(undefined, "en", "edit-changes", many)).toBe(
      "3 changes",
    );
    expect(formatMessage(undefined, "en", "edit-problems", one)).toBe(
      "1 to fix",
    );
    expect(formatMessage(undefined, "en", "edit-problems", many)).toBe(
      "3 to fix",
    );
    expect(
      formatMessage(undefined, "en", "edit-unavailable-problems", one),
    ).toBe("Fix the marked cell before saving.");
    expect(
      formatMessage(undefined, "en", "edit-unavailable-problems", many),
    ).toBe("Fix the marked cells before saving.");
    expect(formatMessage(undefined, "en", "edit-unavailable-limit", one)).toBe(
      "At most 1 cell can be saved at once.",
    );
    expect(
      formatMessage(undefined, "en", "edit-unavailable-limit", { count: 500 }),
    ).toBe("At most 500 cells can be saved at once.");
  });

  test("the announcements after a save", () => {
    expect(formatMessage(undefined, "en", "edit-saved", one)).toBe(
      "Saved 1 change.",
    );
    expect(formatMessage(undefined, "en", "edit-saved", many)).toBe(
      "Saved 3 changes.",
    );
    expect(formatMessage(undefined, "en", "edit-save-refused", one)).toBe(
      "Nothing was saved. 1 cell needs attention.",
    );
    expect(formatMessage(undefined, "en", "edit-save-refused", many)).toBe(
      "Nothing was saved. 3 cells need attention.",
    );
  });

  test("a cell's problem that names a limit", () => {
    expect(problem("too_long", 1)).toBe("At most 1 character");
    expect(problem("too_long", 2000)).toBe("At most 2,000 characters");
    expect(problem("too_many_decimals", 1)).toBe("At most 1 decimal");
    expect(problem("too_many_decimals", 2)).toBe("At most 2 decimals");
    expect(problem("too_many_edits", 1)).toBe(
      "At most 1 cell can be saved at once.",
    );
    expect(problem("too_many_edits", 500)).toBe(
      "At most 500 cells can be saved at once.",
    );
  });
});
