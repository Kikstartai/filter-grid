import { describe, expect, test } from "bun:test";

import { formatMessage, formatProblem } from "./format-message.ts";

describe("formatMessage", () => {
  test("formats English plurals with grouped numbers", () => {
    expect(formatMessage(undefined, "en-US", "rows", { count: 1 })).toBe(
      "1 row",
    );
    expect(formatMessage(undefined, "en-US", "rows", { count: 1234 })).toBe(
      "1,234 rows",
    );
    expect(
      formatMessage(undefined, "en-US", "edit-changes", { count: 0 }),
    ).toBe("No changes");
  });

  test("the row panel's counted sentences agree with one and with many", () => {
    const say = (
      key:
        | "row-panel-unavailable-problems"
        | "row-panel-save-refused"
        | "edit-saved",
      count: number,
    ) => formatMessage(undefined, "en-US", key, { count });
    expect(say("row-panel-unavailable-problems", 1)).toBe(
      "Fix the marked field before saving.",
    );
    expect(say("row-panel-unavailable-problems", 3)).toBe(
      "Fix the marked fields before saving.",
    );
    expect(say("row-panel-save-refused", 1)).toBe(
      "Nothing was saved. 1 field needs attention.",
    );
    expect(say("row-panel-save-refused", 2)).toBe(
      "Nothing was saved. 2 fields need attention.",
    );
    expect(say("edit-saved", 1)).toBe("Saved 1 change.");
    expect(say("edit-saved", 4)).toBe("Saved 4 changes.");
    expect(
      formatMessage(undefined, "en-US", "edit-unavailable-row-panel"),
    ).toBe("Save or cancel the row panel's changes first.");
  });

  test("an override wins, and a key it lacks falls back to English", () => {
    const messages = { loading: "Chargement…" };
    expect(formatMessage(messages, "fr", "loading")).toBe("Chargement…");
    expect(formatMessage(messages, "fr", "no-rows")).toBe("No rows match.");
  });

  test("a missing param falls back to English, then to the key", () => {
    const messages = { "total-sum": "Somme de {label} ({unit})" };
    expect(formatMessage(messages, "fr", "total-sum", { label: "Prix" })).toBe(
      "Prix sum",
    );
    expect(formatMessage(undefined, "en", "total-sum")).toBe("total-sum");
  });

  test("a malformed override falls back to English", () => {
    const messages = { rows: "{count, plural, one {# ligne}" };
    expect(formatMessage(messages, "en", "rows", { count: 2 })).toBe("2 rows");
  });

  test("an unknown key returns the key", () => {
    expect(formatMessage(undefined, "en", "errors.nothing_here")).toBe(
      "errors.nothing_here",
    );
  });
});

describe("formatProblem", () => {
  test("names the field by its label and the op by its label", () => {
    const problem = {
      code: "invalid_op",
      params: {
        field: "total",
        op: "gt",
        label: "Total",
        opLabel: "greater than",
      },
    };
    expect(formatProblem(undefined, "en", problem)).toBe(
      "Total cannot be filtered by greater than.",
    );
  });

  test("falls back to the field key when no label is given", () => {
    expect(
      formatProblem(undefined, "en", {
        code: "unknown_field",
        params: { field: "colour" },
      }),
    ).toBe("Unknown field colour.");
  });

  test("an application code resolves from its errors map", () => {
    const messages = { errors: { sort_nullable: "{label} may be blank." } };
    expect(
      formatProblem(messages, "en", {
        code: "sort_nullable",
        params: { field: "due", label: "Due" },
      }),
    ).toBe("Due may be blank.");
  });

  test("an inherited property is never a message", () => {
    expect(
      formatProblem(undefined, "en", { code: "constructor", params: {} }),
    ).toBe("The request failed (constructor).");
    expect(
      formatProblem(undefined, "en", { code: "toString", params: {} }),
    ).toBe("The request failed (toString).");
  });

  test("a chain of maps is searched in order before English", () => {
    const outer = { errors: { teapot: "Outer {code}." }, "no-rows": "Niks" };
    const inner = { "no-rows": "Nothing here" };
    expect(formatMessage([inner, outer], "en", "no-rows")).toBe("Nothing here");
    expect(
      formatProblem([inner, outer], "en", { code: "teapot", params: {} }),
    ).toBe("Outer teapot.");
    expect(formatMessage([inner, outer], "en", "rows", { count: 5 })).toBe(
      formatMessage(undefined, "en", "rows", { count: 5 }),
    );
  });

  test("an unknown code uses the fallback", () => {
    expect(
      formatProblem({ errors: {} }, "en", { code: "teapot", params: {} }),
    ).toBe("The request failed (teapot).");
  });

  test("numbers in errors are grouped by the locale", () => {
    expect(
      formatProblem(undefined, "en-US", {
        code: "export_too_large",
        params: { limit: 10000 },
      }),
    ).toBe("More than 10,000 rows match. Narrow the filters to export them.");
  });
});
