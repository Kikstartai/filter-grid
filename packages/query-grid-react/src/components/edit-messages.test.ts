import { describe, expect, test } from "bun:test";

import {
  countParams,
  DEFAULT_MESSAGES,
  formatProblemMessage,
} from "./messages.tsx";

const one = countParams(1, "en");
const many = countParams(3, "en");

function problem(code: string, max: number): string {
  return formatProblemMessage(
    DEFAULT_MESSAGES,
    { code, params: { field: "title", max } },
    "en",
  );
}

describe("the edit messages agree with their count", () => {
  test("the unsaved-changes prompt, for one change and for many", () => {
    expect(DEFAULT_MESSAGES.editPromptTitle(one)).toBe(
      "You have 1 unsaved change",
    );
    expect(DEFAULT_MESSAGES.editPromptBody(one)).toBe(
      "Save it, discard it, or keep editing.",
    );
    expect(DEFAULT_MESSAGES.editPromptTitle(many)).toBe(
      "You have 3 unsaved changes",
    );
    expect(DEFAULT_MESSAGES.editPromptBody(many)).toBe(
      "Save them, discard them, or keep editing.",
    );
  });

  test("the edit bar's count and the reasons Save is unavailable", () => {
    expect(DEFAULT_MESSAGES.editChanges(one)).toBe("1 change");
    expect(DEFAULT_MESSAGES.editChanges(many)).toBe("3 changes");
    expect(DEFAULT_MESSAGES.editProblems(one)).toBe("1 to fix");
    expect(DEFAULT_MESSAGES.editProblems(many)).toBe("3 to fix");
    expect(DEFAULT_MESSAGES.editUnavailableProblems(one)).toBe(
      "Fix the marked cell before saving.",
    );
    expect(DEFAULT_MESSAGES.editUnavailableProblems(many)).toBe(
      "Fix the marked cells before saving.",
    );
    expect(DEFAULT_MESSAGES.editUnavailableLimit(one)).toBe(
      "At most 1 cell can be saved at once.",
    );
    expect(DEFAULT_MESSAGES.editUnavailableLimit(countParams(500, "en"))).toBe(
      "At most 500 cells can be saved at once.",
    );
  });

  test("the announcements after a save", () => {
    expect(DEFAULT_MESSAGES.editSaved(one)).toBe("Saved 1 change.");
    expect(DEFAULT_MESSAGES.editSaved(many)).toBe("Saved 3 changes.");
    expect(DEFAULT_MESSAGES.editSaveRefused(one)).toBe(
      "Nothing was saved. 1 cell needs attention.",
    );
    expect(DEFAULT_MESSAGES.editSaveRefused(many)).toBe(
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
