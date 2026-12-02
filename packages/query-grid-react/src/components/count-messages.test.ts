import { describe, expect, test } from "bun:test";

import {
  countParams,
  DEFAULT_MESSAGES,
  formatCappedCount,
  formatLoaded,
  formatProblemMessage,
  formatRows,
} from "./messages.tsx";

const one = countParams(1, "en");
const many = countParams(3, "en");

function problem(code: string, params: Record<string, string | number>) {
  return formatProblemMessage(DEFAULT_MESSAGES, { code, params }, "en");
}

describe("every sentence that carries a count agrees with it", () => {
  test("the row count, capped or not, and the loaded rows and pages", () => {
    expect(formatRows(DEFAULT_MESSAGES, 1, "en")).toBe("1 row");
    expect(formatRows(DEFAULT_MESSAGES, 3, "en")).toBe("3 rows");
    expect(formatRows(DEFAULT_MESSAGES, 10_000, "en", true)).toBe(
      "10,000+ rows",
    );
    expect(formatLoaded(DEFAULT_MESSAGES, 1, 1, "en")).toBe(
      "1 row loaded in 1 keyset page",
    );
    expect(formatLoaded(DEFAULT_MESSAGES, 3, 3, "en")).toBe(
      "3 rows loaded in 3 keyset pages",
    );
  });

  test("a lane count is the number, with a plus when it is capped", () => {
    expect(formatCappedCount(DEFAULT_MESSAGES, 1, "en", false)).toBe("1");
    expect(formatCappedCount(DEFAULT_MESSAGES, 10_000, "en", true)).toBe(
      "10,000+",
    );
  });

  test("the selection", () => {
    expect(DEFAULT_MESSAGES.selectedRows(one)).toBe("1 selected");
    expect(DEFAULT_MESSAGES.selectedRows(many)).toBe("3 selected");
  });

  test("each refusal that names a cap or a limit", () => {
    expect(problem("too_many_values", { field: "Status", max: 1 })).toBe(
      "Status takes at most 1 value.",
    );
    expect(problem("too_many_values", { field: "Status", max: 20 })).toBe(
      "Status takes at most 20 values.",
    );
    expect(problem("too_many_sorts", { max: 1 })).toBe(
      "A sort takes at most 1 column.",
    );
    expect(problem("too_many_sorts", { max: 3 })).toBe(
      "A sort takes at most 3 columns.",
    );
    expect(problem("too_many_filters", { max: 1 })).toBe(
      "At most 1 filter at once.",
    );
    expect(problem("too_many_filters", { max: 20 })).toBe(
      "At most 20 filters at once.",
    );
    expect(problem("export_too_large", { limit: 1 })).toBe(
      "More than 1 row matches. Narrow the filters to export them.",
    );
    expect(problem("export_too_large", { limit: 50_000 })).toBe(
      "More than 50,000 rows match. Narrow the filters to export them.",
    );
    expect(problem("too_many_edits", { max: 1 })).toBe(
      "At most 1 cell can be saved at once.",
    );
    expect(problem("too_many_edits", { max: 500 })).toBe(
      "At most 500 cells can be saved at once.",
    );
  });
});
