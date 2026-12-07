import { describe, expect, test } from "bun:test";

import { listFilterChips, type FieldChip } from "../model/chips.ts";
import { getFieldLabel } from "../model/grid-def.ts";
import { TEST_DEF, TEST_FORMAT } from "../model/grid-def.fixture.ts";
import { defaultQuery } from "../model/query-actions.ts";
import type { Filter } from "../model/query-state.ts";
import {
  formatPill,
  formatSortDirection,
  formatSortEntry,
} from "./format-grid.ts";
import { formatMessage, type Format } from "./format-message.ts";

const format: Format = (key, params) =>
  formatMessage(undefined, "en", key, params);

function pillOf(filter: Filter): string {
  const [chip] = listFilterChips(
    TEST_DEF,
    { ...defaultQuery(TEST_DEF), filters: [filter] },
    TEST_FORMAT,
  );
  return formatPill(
    format,
    TEST_DEF,
    [chip as FieldChip],
    getFieldLabel(TEST_DEF, filter.field),
  );
}

describe("a pill's text", () => {
  test("a list reads its values after the label, and past two says how many more", () => {
    expect(pillOf({ field: "status", op: "in", values: ["open"] })).toBe(
      "Status: Open",
    );
    expect(
      pillOf({ field: "status", op: "in", values: ["open", "done"] }),
    ).toBe("Status: Open, Done");
    expect(
      pillOf({ field: "region", op: "in", values: ["north", "south", null] }),
    ).toBe("Region: North, South +1");
  });

  test("another operator is named, and a range reads its ends", () => {
    expect(
      pillOf({ field: "status", op: "none_of", values: ["open"] }),
    ).toMatch(/^Status: .+ Open$/);
    expect(pillOf({ field: "name", op: "contains", value: "ab" })).toBe(
      "Name: contains “ab”",
    );
    expect(pillOf({ field: "number", op: "between", min: "2", max: "9" })).toBe(
      "Number: 2 – 9",
    );
    expect(
      pillOf({ field: "number", op: "between", min: "2", max: null }),
    ).toBe("Number: from 2");
    expect(
      pillOf({ field: "number", op: "between", min: null, max: "9" }),
    ).toBe("Number: up to 9");
    expect(
      pillOf({ field: "number", op: "not_between", min: "2", max: "9" }),
    ).toBe("Number: not between 2 – 9");
    expect(
      pillOf({ field: "number", op: "not_between", min: null, max: "9" }),
    ).toBe("Number: not between … – 9");
  });
});

describe("a field with two filters", () => {
  test("its one pill reads both", () => {
    const chips = listFilterChips(
      TEST_DEF,
      {
        ...defaultQuery(TEST_DEF),
        filters: [
          { field: "number", op: "gt", value: "2" },
          { field: "number", op: "neq", value: "5" },
        ],
      },
      TEST_FORMAT,
    ).filter((chip): chip is FieldChip => chip.type === "filter");
    expect(formatPill(format, TEST_DEF, chips, "Number")).toMatch(
      /^Number: .+ 2, .+ 5$/,
    );
  });
});

describe("the counted words of the toolbar", () => {
  test("agree with one and with many", () => {
    expect(format("filters-active", { count: 0 })).toBe("Filters");
    expect(format("filters-active", { count: 1 })).toBe("Filters, 1 active");
    expect(format("sort-more", { count: 1 })).toBe("+1");
    expect(format("sort-more", { count: 2 })).toBe("+2");
    expect(format("sort-button-more", { entry: "Total", count: 1 })).toBe(
      "Sort: Total, and 1 more sort",
    );
    expect(format("sort-button-more", { entry: "Total", count: 2 })).toBe(
      "Sort: Total, and 2 more sorts",
    );
    expect(format("pill-values", { values: "A, B", more: 0 })).toBe("A, B");
    expect(format("pill-values", { values: "A, B", more: 1 })).toBe("A, B +1");
    expect(format("pill-values", { values: "A, B", more: 3 })).toBe("A, B +3");
  });

  test("a sort entry reads the field type's direction words", () => {
    expect(
      formatSortEntry(format, TEST_DEF, {
        field: "created_at",
        direction: "desc",
      }),
    ).toBe("Created, newest first");
    expect(
      formatSortEntry(format, TEST_DEF, { field: "name", direction: "asc" }),
    ).toBe("Name, A to Z");
    expect(
      formatSortEntry(format, TEST_DEF, { field: "total", direction: "asc" }),
    ).toBe("Total, lowest first");
    expect(format("sort-button", { entry: "Created, newest first" })).toBe(
      "Sort: Created, newest first",
    );
  });

  test("a direction that starts a label keeps its capital", () => {
    const total = TEST_DEF.fields.find((field) => field.key === "total");
    expect(total && formatSortDirection(format, total, "asc")).toBe(
      "Lowest first",
    );
  });

  test("the group button names one level, then each level in order", () => {
    expect(format("group-button", { count: 0, path: "" })).toBe("Group");
    expect(format("group-button", { count: 1, path: "Status" })).toBe(
      "Group: Status",
    );
    const two = format("group-path", { path: "Status", label: "Channel" });
    const three = format("group-path", { path: two, label: "Region" });
    expect(format("group-button", { count: 3, path: three })).toBe(
      "Group: Status › Channel › Region",
    );
  });
});
