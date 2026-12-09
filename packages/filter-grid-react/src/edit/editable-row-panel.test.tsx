import { describe, expect, test } from "bun:test";

import { reloadSummaries } from "@kikstart/filter-grid";
import { createRowEdit, type RowEdit } from "@kikstart/filter-grid/edit";
import { formatMessage, formatProblem } from "@kikstart/filter-grid/messages";

import type { FilterGridContextValue } from "../provider/filter-grid-context.tsx";
import { DataGrid } from "../ui/data-grid.tsx";
import {
  createFixtureValue,
  loadValue,
  renderLoaded,
  renderValue,
  type GridFixture,
} from "../ui/grid.fixture.tsx";
import { TEST_GRID_DEF } from "../ui/fields.fixture.ts";
import {
  RowPanel,
  RowPanelLayout,
  type RowPanelProps,
} from "../ui/row-panel.tsx";
import { RowPanelEditContext } from "../ui/row-panel-edit.ts";
import { EditableRowPanel } from "./editable-row-panel.tsx";
import { PanelEditActions } from "./panel/panel-actions.tsx";
import { PanelFieldRow } from "./panel/panel-field.tsx";
import { PanelNotes } from "./panel/panel-notes.tsx";
import { PanelEditStateContext } from "./panel-edit-state.ts";

function renderPanel(fixture: GridFixture): Promise<string> {
  return renderLoaded(
    <EditableRowPanel titleField="number">
      <RowPanelLayout>
        <DataGrid />
      </RowPanelLayout>
    </EditableRowPanel>,
    { queryString: "row=row-1", ...fixture },
  );
}

const EDIT_BUTTON = 'data-row-panel="edit"';

const TEXT = {
  format: (key: string, params?: Record<string, unknown>) =>
    formatMessage(undefined, "en-US", key as never, params as never),
  formatProblem: (problem: Parameters<typeof formatProblem>[2]) =>
    formatProblem(undefined, "en-US", problem),
  formatCell: () => "",
  locale: "en-US",
  currency: undefined,
  timeZone: "UTC",
};

async function editRow(editable: string[]) {
  const value = createFixtureValue({ editable, queryString: "row=row-1" });
  await loadValue(value);
  const { state, meta } = value;
  const session = createRowEdit({
    def: meta.def,
    query: state.query,
    rows: state.rows,
    panel: state.rowPanel,
    reloadSummaries: () => reloadSummaries(state),
    announce: () => undefined,
    settings: {
      source: meta.source,
      text: TEXT,
      editable: meta.editable,
      editLimit: meta.editLimit,
    },
  });
  session.start("row-1");
  const row = state.rows.getState().rows.find((item) => item.id === "row-1")!;
  return { value, session, row };
}

function renderEditing(
  value: FilterGridContextValue,
  session: RowEdit,
  body?: RowPanelProps["body"],
) {
  return renderValue(
    value,
    <PanelEditStateContext
      value={{
        session,
        mode: "read",
        start: () => undefined,
        preload: () => undefined,
      }}
    >
      <RowPanelEditContext
        value={{
          Actions: PanelEditActions,
          Notes: PanelNotes,
          FieldRow: PanelFieldRow,
          onKeyDown: null,
        }}
      >
        <RowPanel titleField="number" body={body}>
          <RowPanelLayout>
            <span />
          </RowPanelLayout>
        </RowPanel>
      </RowPanelEditContext>
    </PanelEditStateContext>,
  );
}

function fieldOf(html: string, key: string): string {
  const at = html.indexOf(`data-panel-field="${key}"`);
  const end = html.indexOf("data-panel-field=", at + 1);
  return html.slice(html.lastIndexOf("<div", at), end < 0 ? undefined : end);
}

describe("the editable row panel", () => {
  test("offers no Edit when no field is listed, when only the key is, or when the listed field has no editor", async () => {
    expect(await renderPanel({})).not.toContain(EDIT_BUTTON);
    expect(await renderPanel({ editable: ["id"] })).not.toContain(EDIT_BUTTON);
    expect(await renderPanel({ editable: ["total"] })).not.toContain(
      EDIT_BUTTON,
    );
  });

  test("offers no Edit when the def's panel shows no editable field", async () => {
    const html = await renderPanel({
      editable: ["name"],
      def: { ...TEST_GRID_DEF, panel: [{ fields: ["number", "total"] }] },
    });
    expect(html).toContain('data-panel-field="number"');
    expect(html).not.toContain(EDIT_BUTTON);
  });

  test("the read panel never offers Edit", async () => {
    const html = await renderLoaded(
      <RowPanel>
        <RowPanelLayout>
          <DataGrid />
        </RowPanelLayout>
      </RowPanel>,
      { editable: ["name"], queryString: "row=row-1" },
    );
    expect(html).not.toContain(EDIT_BUTTON);
  });
});

describe("a row edited in the panel", () => {
  test("an editable field is an input labelled by its field, and the others say why they can't change", async () => {
    const { value, session } = await editRow(["name", "total"]);
    const html = renderEditing(value, session);
    const name = fieldOf(html, "name");
    expect(name).toContain('data-panel-editor="name"');
    expect(name).toContain('value="Name 1"');
    expect(name).toMatch(/<label[^>]*for="([^"]+)"[^>]*><bdi>Name<\/bdi>/);
    const labelFor = /<label[^>]*for="([^"]+)"/.exec(name)?.[1];
    expect(name).toContain(`id="${labelFor}"`);
    const number = fieldOf(html, "number");
    expect(number).toContain("data-read-only");
    expect(number).toContain('title="Number can&#x27;t be edited."');
    expect(number).toContain('aria-label="Read-only"');
    expect(fieldOf(html, "total")).toContain(
      'title="Total can&#x27;t be edited here yet."',
    );
    expect(fieldOf(html, "id")).toContain('title="ID can&#x27;t be edited."');
  });

  test("Save is unavailable with its reason until something changes", async () => {
    const { value, session, row } = await editRow(["name"]);
    const before = renderEditing(value, session);
    expect(before).toContain('data-row-panel="save"');
    expect(before).toContain('title="Nothing has changed."');
    expect(before).toContain('data-row-panel="cancel"');
    expect(before).not.toContain(EDIT_BUTTON);
    session.type(row, "name", "Changed", row.name ?? null);
    session.commitTyping();
    const after = renderEditing(value, session);
    expect(after).not.toContain('title="Nothing has changed."');
    expect(fieldOf(after, "name")).toContain(
      "<bdi>Changed, not saved yet.</bdi>",
    );
  });

  test("a conflict shows the value the row now holds, with Keep mine and Take theirs", async () => {
    const { value, session, row } = await editRow(["name"]);
    session.drafts.setValue({ id: "row-1", field: "name" }, "Mine", row.name);
    session.drafts.markFailures([
      {
        id: "row-1",
        field: "name",
        code: "conflict",
        params: {},
        current: "Theirs",
      },
    ]);
    const name = fieldOf(renderEditing(value, session), "name");
    expect(name).toContain('data-panel-problem="conflict"');
    expect(name).toContain("Changed elsewhere to");
    expect(name).toContain('data-edit-keep-mine="panel"');
    expect(name).toContain('data-edit-take-theirs="panel"');
    expect(name).toContain("<bdi>Keep mine</bdi>");
  });

  test("a failed save and a discard are said in the panel's body", async () => {
    const { value, session } = await editRow(["name"]);
    session.status.set({
      ...session.status.get(),
      failure: "Nothing was saved. Offline",
    });
    expect(renderEditing(value, session)).toContain(
      'role="alert" data-row-panel-failure=""><bdi>Nothing was saved. Offline</bdi>',
    );
    session.status.set({
      ...session.status.get(),
      key: null,
      failure: null,
      discarded: { changes: 2, key: "row-1" },
    });
    expect(renderEditing(value, session)).toContain(
      "<bdi>2 unsaved changes were discarded.</bdi>",
    );
  });
});
