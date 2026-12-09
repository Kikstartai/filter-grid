import { describe, expect, test } from "bun:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { FormatProvider } from "../../ui/messages.tsx";
import { CellInput } from "./cell-input.tsx";
import { EditBar, type EditBarProps } from "./edit-bar.tsx";

const noop = () => undefined;

const BAR: EditBarProps = {
  changes: 3,
  problems: 0,
  conflicts: 0,
  activeConflict: false,
  unavailableReason: null,
  saving: false,
  failure: null,
  onSave: noop,
  onCancel: noop,
  onNextProblem: noop,
  onKeepMine: noop,
  onTakeTheirs: noop,
  onKeepAllMine: noop,
  onTakeAllTheirs: noop,
  onLeave: noop,
};

function render(element: ReactElement): string {
  return renderToStaticMarkup(element);
}

function tag(html: string, marker: string): string {
  const at = html.indexOf(marker);
  return at < 0
    ? ""
    : html.slice(html.lastIndexOf("<", at), html.indexOf(">", at));
}

describe("the edit bar", () => {
  test("an unavailable Save stays focusable and pressable, so a press can say why", () => {
    const html = render(
      <EditBar
        {...BAR}
        problems={1}
        unavailableReason="Fix the marked cells."
      />,
    );
    const save = tag(html, "data-edit-save");
    expect(save).toContain('aria-disabled="true"');
    expect(save).toContain('title="Fix the marked cells."');
    expect(save).not.toContain(" disabled=");
    expect(save).not.toContain("data-variant");
    expect(html).toContain('data-edit-note="unavailable"');
    const idle = render(
      <EditBar {...BAR} changes={0} unavailableReason="Nothing has changed." />,
    );
    expect(tag(idle, "data-edit-save")).toContain('aria-disabled="true"');
    expect(idle).not.toContain('data-edit-note="unavailable"');
    expect(idle).toContain("No changes");
  });

  test("a conflict offers Keep mine and Take theirs, for the cell and for all", () => {
    const one = render(<EditBar {...BAR} conflicts={1} activeConflict />);
    expect(one).toContain('data-edit-keep-mine="cell"');
    expect(one).toContain('data-edit-take-theirs="cell"');
    expect(one).not.toContain('data-edit-keep-mine="all"');
    const many = render(<EditBar {...BAR} conflicts={2} />);
    expect(many).toContain('data-edit-keep-mine="all"');
    expect(many).toContain("Take all theirs");
    expect(many).not.toContain('data-edit-keep-mine="cell"');
  });

  test("a failed save and a save in flight are shown", () => {
    const html = render(
      <EditBar {...BAR} saving failure="Nothing was saved." />,
    );
    expect(html).toContain('data-edit-note="failure"');
    expect(html).toContain("Saving…");
    expect(tag(html, "data-edit-save")).toContain('aria-disabled="true"');
  });

  test("every sentence comes from the messages", () => {
    const html = render(
      <FormatProvider
        messages={{ "edit-save": "Stoor", "edit-cancel": "Kanselleer" }}
      >
        <EditBar {...BAR} />
      </FormatProvider>,
    );
    expect(html).toContain("Stoor");
    expect(html).toContain("Kanselleer");
  });
});

describe("the cell input", () => {
  test("it is a plain named input marked as the cell's editor", () => {
    const html = render(
      <CellInput label="Status, row 12" bind={() => noop} onBlur={noop} />,
    );
    expect(html).toContain('aria-label="Status, row 12"');
    expect(html).toContain('data-cell-editor=""');
    expect(html).toContain('class="qg-cell-input"');
    expect(html).not.toContain("value=");
  });
});
