import { describe, expect, test } from "bun:test";

import { formatProblem } from "@kikstart/filter-grid/messages";

function problem(code: string, params: Record<string, string | number>) {
  return formatProblem(undefined, "en", { code, params });
}

describe("every sentence that carries a count agrees with it", () => {
  test("each refusal that names a cap or a limit", () => {
    expect(
      problem("too_many_values", { field: "status", label: "Status", max: 1 }),
    ).toBe("Status takes at most 1 value.");
    expect(
      problem("too_many_values", { field: "status", label: "Status", max: 20 }),
    ).toBe("Status takes at most 20 values.");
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
    expect(problem("export_too_large", { limit: 10_000 })).toBe(
      "More than 10,000 rows match. Narrow the filters to export them.",
    );
    expect(problem("too_many_edits", { max: 1 })).toBe(
      "At most 1 cell can be saved at once.",
    );
    expect(problem("too_many_edits", { max: 500 })).toBe(
      "At most 500 cells can be saved at once.",
    );
  });
});
