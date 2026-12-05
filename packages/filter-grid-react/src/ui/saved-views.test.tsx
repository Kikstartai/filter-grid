import { describe, expect, test } from "bun:test";

import type { SavedView, ViewPersistence } from "@kikstart/filter-grid";

import { createFixtureValue, renderValue } from "./grid.fixture.tsx";
import { SavedViews } from "./saved-views.tsx";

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
