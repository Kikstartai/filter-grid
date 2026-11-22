import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { SavedViews, type SavedViewsProps } from "./saved-views.tsx";

const VIEWS = [
  { id: "a", name: "Open orders" },
  { id: "b", name: "North" },
];

function render(props: Partial<SavedViewsProps>): string {
  return renderToStaticMarkup(
    <SavedViews
      views={VIEWS}
      appliedId={null}
      modified={false}
      onSave={() => null}
      onApply={() => undefined}
      onRename={() => null}
      onDelete={() => undefined}
      onSaveOver={() => undefined}
      {...props}
    />,
  );
}

describe("SavedViews", () => {
  test("with no view applied the trigger says Views alone", () => {
    const html = render({});
    expect(html).toContain('data-part="saved-views-trigger"');
    expect(html).not.toContain("data-view-applied");
    expect(html).not.toContain("data-view-modified");
  });

  test("the trigger names the applied view", () => {
    const html = render({ appliedId: "a" });
    expect(html).toContain(
      '<bdi class="qg-saved-views-applied" data-view-applied="true">Open orders</bdi>',
    );
    expect(html).not.toContain("data-view-modified");
  });

  test("a modified view carries the Modified badge", () => {
    expect(render({ appliedId: "a", modified: true })).toContain(
      '<span class="qg-badge" data-tone="warning" data-view-modified="true"><bdi>Modified</bdi></span>',
    );
  });
});
