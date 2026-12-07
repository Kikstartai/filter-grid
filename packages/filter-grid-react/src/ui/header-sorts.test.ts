import { describe, expect, mock, test } from "bun:test";

import type { Sort } from "@kikstart/filter-grid";

import {
  listHeaderSorts,
  pressNextSort,
  type HeaderControls,
} from "./header-sorts.ts";

function controls(): HeaderControls & {
  onSortAdd: ReturnType<typeof mock>;
  onSortRemove: ReturnType<typeof mock>;
} {
  return {
    onSortAdd: mock(),
    onSortRemove: mock(),
    onResize: () => undefined,
    onReorder: () => undefined,
  };
}

const BY_TOTAL: Sort[] = [{ field: "total", direction: "desc" }];

describe("the header's sorts", () => {
  test("are the controls' sorts, or none", () => {
    expect(listHeaderSorts(controls())).toEqual([]);
    expect(listHeaderSorts({ ...controls(), sorts: BY_TOTAL })).toBe(BY_TOTAL);
  });
});

describe("pressing a header to add it to the sort", () => {
  test("a new column joins in the first sort's direction", () => {
    const header = controls();
    pressNextSort(header, BY_TOTAL, "name");
    expect(header.onSortAdd).toHaveBeenCalledWith("name", "desc");
    expect(header.onSortRemove).not.toHaveBeenCalled();
  });

  test("with no sort yet a column sorts ascending", () => {
    const header = controls();
    pressNextSort(header, [], "name");
    expect(header.onSortAdd).toHaveBeenCalledWith("name", "asc");
  });

  test("a further column in the first's direction flips, and one already flipped leaves the sort", () => {
    const header = controls();
    pressNextSort(
      header,
      [...BY_TOTAL, { field: "name", direction: "desc" }],
      "name",
    );
    expect(header.onSortAdd).toHaveBeenCalledWith("name", "asc");
    pressNextSort(
      header,
      [...BY_TOTAL, { field: "name", direction: "asc" }],
      "name",
    );
    expect(header.onSortRemove).toHaveBeenCalledWith("name");
    expect(header.onSortAdd).toHaveBeenCalledTimes(1);
  });

  test("a header with no sort callbacks does nothing", () => {
    const header: HeaderControls = {
      onResize: () => undefined,
      onReorder: () => undefined,
    };
    expect(() => {
      pressNextSort(header, BY_TOTAL, "name");
      pressNextSort(
        header,
        [...BY_TOTAL, { field: "name", direction: "asc" }],
        "name",
      );
    }).not.toThrow();
  });
});
