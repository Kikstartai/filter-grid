import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { DataGrid } from "../ui/data-grid.tsx";
import { renderGrid, renderLoaded } from "../ui/grid.fixture.tsx";
import { EditableDataGrid, EditButton } from "./editable-data-grid.tsx";

function editButton(html: string): string {
  const at = html.indexOf("data-edit-start");
  return at < 0
    ? ""
    : html.slice(
        html.lastIndexOf("<button", at),
        html.indexOf("</button>", at),
      );
}

function renderWithButton(queryString: string, editable?: string[]): string {
  return renderGrid(
    <EditableDataGrid>
      <EditButton />
      <DataGrid.Body />
    </EditableDataGrid>,
    { queryString, editable },
  );
}

describe("the Edit button", () => {
  test("outside an editable grid it draws nothing", () => {
    expect(renderToStaticMarkup(<EditButton />)).toBe("");
  });

  test("with editable fields on the table it is pressable, with no reason", () => {
    const button = editButton(renderWithButton("", ["name"]));
    expect(button).toContain('class="qg-edit-start');
    expect(button).toEndWith("</svg>Edit");
    expect(button).not.toContain("aria-disabled");
    expect(button).not.toContain("aria-busy");
    expect(button).not.toContain("title=");
  });

  test("with no editable field there is no button", () => {
    expect(editButton(renderWithButton(""))).toBe("");
  });

  test("a grouped grid keeps the button, unavailable with its reason", () => {
    const button = editButton(renderWithButton("group=status", ["name"]));
    expect(button).toContain('aria-disabled="true"');
    expect(button).toContain('title="Clear the grouping to edit."');
    expect(button).not.toContain("aria-busy");
  });

  test("while Edit mode loads the button is busy and cannot be pressed again", () => {
    const button = editButton(renderWithButton("edit=1", ["name"]));
    expect(button).toContain('aria-busy="true"');
    expect(button).toContain('aria-disabled="true"');
  });
});

describe("the editable grid", () => {
  test("with no parts of its own it draws the whole default grid inside its frame", async () => {
    const html = await renderLoaded(<EditableDataGrid />, {
      editable: ["name"],
    });
    expect(html).toContain('data-part="editable-grid"');
    expect(html).toContain('data-part="grid"');
    expect(html).not.toContain("data-editing");
    expect(html).not.toContain('data-part="edit-discarded"');
  });

  test("its own parts replace the default ones", () => {
    const html = renderGrid(
      <EditableDataGrid>
        <span data-own-part />
      </EditableDataGrid>,
      { editable: ["name"] },
    );
    expect(html).toContain('data-own-part="true"');
    expect(html).not.toContain('data-part="grid-scroller"');
  });
});
