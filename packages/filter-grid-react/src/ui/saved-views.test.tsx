import { describe, expect, test } from "bun:test";

import { Popover } from "@ui-sdk/react/popover";

import {
  patchColumn,
  type BaseGridDef,
  type PresetViewDef,
  type SavedView,
  type ViewPersistence,
} from "@kikstart/filter-grid";

import type { FilterGridContextValue } from "../provider/filter-grid-context.tsx";
import { TEST_GRID_DEF } from "./fields.fixture.ts";
import { createFixtureValue, renderValue } from "./grid.fixture.tsx";
import { SavedViews, SavedViewsPanel } from "./saved-views.tsx";

function memoryPersistence(): ViewPersistence {
  let views: SavedView[] = [];
  return {
    load: () => views,
    save: (next) => {
      views = next;
    },
  };
}

const BIG: PresetViewDef = {
  id: "view-1",
  label: "Big orders placed by the northern region this quarter",
  filters: [{ field: "total", op: "gte", value: "100" }],
};
const UNNAMED: PresetViewDef = {
  id: "unnamed",
  label: "Unnamed",
  filters: [{ field: "note", op: "blank" }],
};
const PRESET_DEF: BaseGridDef = { ...TEST_GRID_DEF, views: [BIG, UNNAMED] };

function createPresetValue(): FilterGridContextValue {
  return createFixtureValue({
    def: PRESET_DEF,
    viewPersistence: memoryPersistence(),
  });
}

function renderPanel(value: FilterGridContextValue): string {
  return renderValue(
    value,
    <Popover>
      <SavedViewsPanel />
    </Popover>,
  );
}

function renderTrigger(value: FilterGridContextValue): string {
  return renderValue(value, <SavedViews />);
}

describe("SavedViews with preset views", () => {
  test("with no presets and no saved views the panel says there are none", () => {
    const html = renderPanel(
      createFixtureValue({ viewPersistence: memoryPersistence() }),
    );
    expect(html).toContain("No saved views yet.");
    expect(html).not.toContain("data-preset-view");
  });

  test("a filter change marks the preset Modified and undoing it clears that, while a column or layout change never does", async () => {
    const value = createPresetValue();
    await value.actions.applyPresetView(BIG.id);
    const { columns } = value.state;
    columns.setColumns(
      patchColumn(columns.getColumns(), "total", { width: 300, pinned: true }),
    );
    value.actions.setDisplay("list");
    expect(renderTrigger(value)).not.toContain("data-view-modified");
    value.actions.dispatch({
      type: "setFilter",
      filter: { field: "region", op: "in", values: ["north"] },
    });
    const modified = renderTrigger(value);
    expect(modified).toContain("data-view-modified");
    expect(renderPanel(value)).not.toContain("data-view-save-over");
    value.actions.dispatch({ type: "removeFilter", field: "region" });
    expect(renderTrigger(value)).not.toContain("data-view-modified");
  });

  test("a preset and a saved view sharing an id are pressed apart", async () => {
    const value = createPresetValue();
    await value.actions.saveView("Mine");
    await value.actions.applyPresetView(BIG.id);
    const html = renderPanel(value);
    expect(html).toMatch(/aria-pressed="true"[^>]*data-preset-apply/);
    expect(html).toMatch(/aria-pressed="false"[^>]*data-view-apply/);
  });
});
