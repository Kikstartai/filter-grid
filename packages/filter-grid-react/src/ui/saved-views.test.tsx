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

async function renderApplied(modified: boolean): Promise<string> {
  const fixture = { viewPersistence: memoryPersistence() };
  const value = createFixtureValue(fixture);
  await value.actions.saveView("Open orders");
  if (modified) {
    value.actions.setLayout("board");
  }
  return renderValue(value, <SavedViews />, fixture);
}

describe("SavedViews", () => {
  test("with no view applied the trigger says Views alone", () => {
    const fixture = { viewPersistence: memoryPersistence() };
    const html = renderValue(
      createFixtureValue(fixture),
      <SavedViews />,
      fixture,
    );
    expect(html).toContain('data-part="saved-views-trigger"');
    expect(html).not.toContain("data-view-applied");
    expect(html).not.toContain("data-view-modified");
  });

  test("the trigger names the applied view", async () => {
    const html = await renderApplied(false);
    expect(html).toContain(
      '<bdi class="qg-saved-views-applied" data-view-applied="true">Open orders</bdi>',
    );
    expect(html).not.toContain("data-view-modified");
  });

  test("a modified view carries the Modified badge", async () => {
    expect(await renderApplied(true)).toContain(
      '<span class="qg-badge" data-tone="warning" data-view-modified="true"><bdi>Modified</bdi></span>',
    );
  });
});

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

  test("presets are listed first as apply buttons only, and the empty text is gone", () => {
    const html = renderPanel(createPresetValue());
    expect(html).not.toContain("No saved views yet.");
    expect(html).toContain('aria-label="Preset views"');
    expect(html.indexOf(`data-preset-view="${BIG.label}"`)).toBeLessThan(
      html.indexOf('data-preset-view="Unnamed"'),
    );
    expect(html.indexOf("data-preset-view")).toBeLessThan(
      html.indexOf("data-view-name"),
    );
    expect(html).toContain('aria-pressed="false"');
    expect(html).not.toContain("data-view-rename");
    expect(html).not.toContain("data-view-delete");
  });

  test("an applied preset is pressed and named on the trigger, without a save-over button", async () => {
    const value = createPresetValue();
    await value.actions.applyPresetView(BIG.id);
    const panel = renderPanel(value);
    expect(panel).toMatch(
      new RegExp(
        `aria-pressed="true"[^>]*data-preset-apply[^>]*><bdi>${BIG.label}</bdi>`,
      ),
    );
    expect(panel).not.toContain("data-view-save-over");
    const trigger = renderTrigger(value);
    expect(trigger).toContain(
      `<bdi class="qg-saved-views-applied" data-view-applied="true">${BIG.label}</bdi>`,
    );
    expect(trigger).not.toContain("data-view-modified");
  });

  test("a filter change marks the preset Modified and undoing it clears that, while a column or layout change never does", async () => {
    const value = createPresetValue();
    await value.actions.applyPresetView(BIG.id);
    const { columns } = value.state;
    columns.setColumns(
      patchColumn(columns.getColumns(), "total", { width: 300, pinned: true }),
    );
    value.actions.setLayout("list");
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
