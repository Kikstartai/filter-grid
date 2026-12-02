import { describe, expect, test } from "bun:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { DataGrid } from "../../components/data-grid.tsx";
import { TEST_FIELDS, TEST_ROWS } from "../../components/fields.fixture.ts";
import {
  GridEditContext,
  type GridEditing,
} from "../../components/grid-edit.ts";
import { FilterGridMessagesProvider } from "../../components/messages.tsx";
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
  test("it shows Save, Cancel and the number of changed cells", () => {
    const html = render(<EditBar {...BAR} />);
    expect(html).toContain('data-part="edit-bar"');
    expect(html).toContain('data-edit-changes="3"');
    expect(html).toContain("3 changes");
    expect(html).toContain("Cancel");
    expect(tag(html, "data-edit-save")).not.toContain("aria-disabled");
    expect(tag(html, "data-edit-save")).toContain('data-variant="solid"');
    expect(html).not.toContain("data-edit-problems");
    expect(render(<EditBar {...BAR} changes={1} />)).toContain("1 change<");
  });

  test("problems add a count that walks them", () => {
    const html = render(
      <EditBar
        {...BAR}
        problems={2}
        unavailableReason="Fix the marked cells before saving."
      />,
    );
    expect(html).toContain('data-edit-problems="2"');
    expect(tag(html, "data-edit-problems")).toContain(
      'data-variant="destructive"',
    );
    expect(html).toContain("2 to fix");
    expect(html).toContain('title="Go to the next cell to fix"');
  });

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
      <FilterGridMessagesProvider
        messages={{ editSave: "Stoor", editCancel: "Kanselleer" }}
      >
        <EditBar {...BAR} />
      </FilterGridMessagesProvider>,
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

describe("the grid in Edit mode, read from the edit context", () => {
  const editing: GridEditing = {
    Row: ({ children, row }) => children({ row, unmatched: null, cells: {} }),
    Editor: () => null,
    readOnly: { number: "Number can't be edited." },
    attachSheet: () => noop,
    onCellKeyDown: () => false,
    onCellDoubleClick: noop,
  };
  const props = {
    fields: TEST_FIELDS,
    rows: TEST_ROWS,
    hasNext: false,
    onEndReached: noop,
    loading: false,
  };

  test("a read-only column's header carries a lock with its reason", () => {
    const html = render(
      <GridEditContext value={editing}>
        <DataGrid {...props} />
      </GridEditContext>,
    );
    expect(html).toContain('data-editing=""');
    expect(tag(html, 'data-header-lock="number"')).toContain(
      'title="Number can&#x27;t be edited."',
    );
    expect(html).not.toContain('data-header-lock="name"');
  });

  test("read mode draws no editing marks at all", () => {
    const html = render(<DataGrid {...props} />);
    expect(html).not.toContain("data-editing");
    expect(html).not.toContain("data-header-lock");
    expect(html).not.toContain("aria-readonly");
    expect(html).not.toContain("data-edit");
  });
});
