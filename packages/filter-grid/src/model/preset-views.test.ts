import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import { createMemoryDataSource } from "./memory-source.fixture.ts";
import { TEST_DEF } from "./grid-def.fixture.ts";
import type { BaseGridDef } from "./grid-def.ts";
import {
  encodePresetView,
  getMatchingPreset,
  isPresetModified,
  isSameAppliedView,
  listPresetViews,
  toPresetQuery,
  validatePresetViews,
  type PresetViewDef,
} from "./preset-views.ts";
import type { QueryState } from "./query-state.ts";
import { GRID_LAYOUTS, type GridLayout } from "./query-store.ts";
import {
  arbitraryQuery,
  FC_PARAMS,
  FC_TIMEOUT,
  WIDE_CAPABILITIES,
  WIDE_DEF,
} from "./query.fixture.ts";
import { encodeViewState, readUrlState } from "./url-state.ts";

const BIG: PresetViewDef = {
  id: "big",
  label: "Big",
  filters: [{ field: "total", op: "gte", value: "100" }],
};

const DEF: BaseGridDef = { ...TEST_DEF, views: [BIG] };
const CAPABILITIES = createMemoryDataSource(DEF, []).capabilities;

describe("preset views", () => {
  test("a preset encodes to its query in the current layout, its sort falling back to the def's default", () => {
    const encoded = encodePresetView(DEF, CAPABILITIES, BIG, "board");
    const read = readUrlState(DEF, CAPABILITIES, encoded);
    expect(read.layout).toBe("board");
    expect(read.query).toEqual({
      filters: BIG.filters ?? [],
      combine: "and",
      search: null,
      sort: TEST_DEF.defaultSort,
      group: [],
      cursor: null,
    });
  });

  test("a preset is modified by a query change and never by a layout change", () => {
    const query = toPresetQuery(DEF, CAPABILITIES, BIG);
    for (const layout of GRID_LAYOUTS) {
      expect(isPresetModified(DEF, CAPABILITIES, BIG, query, layout)).toBe(
        false,
      );
    }
    const changed = { ...query, filters: [] };
    expect(isPresetModified(DEF, CAPABILITIES, BIG, changed, "table")).toBe(
      true,
    );
    expect(getMatchingPreset(DEF, CAPABILITIES, query, "list")).toBe(BIG);
    expect(getMatchingPreset(DEF, CAPABILITIES, changed, "list")).toBeNull();
  });

  test("a preset the source's capabilities cannot answer is left out of the list", () => {
    const searched: PresetViewDef = { id: "s", label: "S", search: "abc" };
    const def = { ...DEF, views: [BIG, searched] };
    expect(listPresetViews(def, CAPABILITIES)).toEqual([BIG, searched]);
    const unsearchable = {
      ...CAPABILITIES,
      searchFields: [],
      allows: (query: QueryState) =>
        query.search === null && CAPABILITIES.allows(query),
    };
    expect(listPresetViews(def, unsearchable)).toEqual([BIG]);
  });

  test("a preset and a saved view sharing an id are told apart", () => {
    const preset = { type: "preset" as const, id: "view-1" };
    const saved = { type: "saved" as const, id: "view-1" };
    expect(isSameAppliedView(preset, saved)).toBe(false);
    expect(isSameAppliedView(preset, { ...preset })).toBe(true);
    expect(isSameAppliedView(null, null)).toBe(true);
    expect(isSameAppliedView(preset, null)).toBe(false);
  });

  const arbitraryPreset: fc.Arbitrary<PresetViewDef> = fc
    .tuple(arbitraryQuery, fc.boolean())
    .map(([query, keepSort]) => ({
      id: "p",
      label: "P",
      filters: query.filters,
      combine: query.combine,
      search: query.search ?? undefined,
      sort: keepSort ? query.sort : undefined,
    }));

  // The URL writes filters in a canonical order, so a preset's filters come back as the same set.
  const listFilterKeys = (query: QueryState): string[] =>
    query.filters.map((filter) => JSON.stringify(filter)).sort();

  const arbitraryLayout: fc.Arbitrary<GridLayout> = fc.constantFrom(
    ...GRID_LAYOUTS,
  );

  test(
    "any valid preset round-trips through the URL reader to its query, in the layout it was encoded with",
    () => {
      fc.assert(
        fc.property(arbitraryPreset, arbitraryLayout, (preset, layout) => {
          const def = { ...WIDE_DEF, views: [preset] };
          expect(validatePresetViews(def)).toBeNull();
          const read = readUrlState(
            def,
            WIDE_CAPABILITIES,
            encodePresetView(def, WIDE_CAPABILITIES, preset, layout),
          );
          expect(read.layout).toBe(layout);
          const expected = toPresetQuery(def, WIDE_CAPABILITIES, preset);
          expect({ ...read.query, filters: [] }).toEqual({
            ...expected,
            filters: [],
          });
          expect(listFilterKeys(read.query)).toEqual(listFilterKeys(expected));
          expect(read.query.sort).toEqual(preset.sort ?? def.defaultSort);
          expect(
            encodeViewState(def, WIDE_CAPABILITIES, read.query, layout),
          ).toBe(encodePresetView(def, WIDE_CAPABILITIES, preset, layout));
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});
