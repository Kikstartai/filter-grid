import { describe, expect, test } from "bun:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { CardList } from "./card-list.tsx";
import { TEST_FIELDS, TEST_ROWS } from "./fields.fixture.ts";
import { readRowCommand } from "@kikstart/filter-grid/ui";
import { StatusBoard } from "./status-board.tsx";

const noop = () => undefined;
const ROW_WINDOW = {
  rows: TEST_ROWS,
  hasNext: false,
  onEndReached: noop,
  loading: false,
};

function render(element: ReactElement): string {
  return renderToStaticMarkup(element);
}

function countCards(html: string): number {
  return html.match(/data-card=/g)?.length ?? 0;
}

function renderCards(props: Partial<Parameters<typeof CardList>[0]> = {}) {
  return render(
    <CardList
      fields={TEST_FIELDS}
      {...ROW_WINDOW}
      titleField="number"
      badgeField="status"
      {...props}
    />,
  );
}

function renderBoard(props: Partial<Parameters<typeof StatusBoard>[0]> = {}) {
  return render(
    <StatusBoard
      lanes={[
        {
          id: "open",
          label: "Open",
          rows: TEST_ROWS.filter((row) => row.status === "open"),
          hasNext: false,
          onEndReached: noop,
        },
      ]}
      fields={TEST_FIELDS}
      titleField="number"
      detailFields={["name"]}
      onMove={noop}
      canMove={() => true}
      {...props}
    />,
  );
}

describe("selection in the card list", () => {
  test("each card has a check, and the bar is there, hidden while nothing is selected", () => {
    const html = renderCards();
    expect(html.match(/data-select-row=/g)).toHaveLength(countCards(html));
    expect(html).toContain('role="checkbox"');
    expect(html).toContain('aria-checked="false"');
    expect(html).toContain('data-part="list-selection"');
    expect(html).toContain('class="qg-selection qg-selection-empty"');
    expect(html).toContain("<bdi>Clear selection</bdi>");
    expect(html).not.toContain("data-select-matching");
  });

  test("a host puts its bulk actions in the bar", () => {
    const html = renderCards({
      selectionActions: <span data-bulk>Archive</span>,
    });
    expect(html).toContain(
      '<span class="qg-selection-actions"><span data-bulk="true">Archive</span></span>',
    );
  });

  test("the cards are one tab stop, each named for its row", () => {
    const html = renderCards({ rowLabel: (row) => String(row.name) });
    expect(html).toContain('aria-label="Name 0"');
    expect(html.match(/<article[^>]*tabindex="0"/g)).toHaveLength(1);
  });
});

describe("open and actions in the card list", () => {
  test("with an href the title is a link kept out of the tab order, and an unsafe one is plain", () => {
    const html = renderCards({ rowHref: (row) => `/things/${row.id}` });
    expect(html).toContain(
      '<a class="qg-row-open" href="/things/row-0" tabindex="-1" data-row-open="row-0">',
    );
    expect(html.match(/data-row-open=/g)).toHaveLength(countCards(html));
    const unsafe = renderCards({ rowHref: () => "javascript:alert(1)" });
    expect(unsafe).not.toContain("data-row-open");
  });

  test("with a callback alone the title is a button, and without either it is plain", () => {
    expect(renderCards({ onRowOpen: noop })).toContain('data-row-open="row-0"');
    const plain = renderCards();
    expect(plain).not.toContain("data-row-open");
    expect(plain).not.toContain("data-row-actions");
  });

  test("row actions add one trigger a card, named for its row", () => {
    const html = renderCards({
      rowLabel: (row) => String(row.name),
      rowActions: () => <span>Rename</span>,
    });
    expect(html.match(/data-row-actions=/g)).toHaveLength(countCards(html));
    expect(html).toContain('aria-label="Actions for Name 0"');
  });
});

describe("the lanes", () => {
  test("the board has the selection bar, with the host's bulk actions", () => {
    const html = renderBoard({
      selectionActions: <span data-bulk>Archive</span>,
    });
    expect(html).toContain('data-part="board-selection"');
    expect(html).toContain('class="qg-selection qg-selection-empty"');
    expect(html).toContain('<span data-bulk="true">Archive</span>');
  });
});

describe("row keys", () => {
  const key = (init: KeyboardEventInit) =>
    readRowCommand({
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      ...init,
    } as KeyboardEvent);

  test("Enter opens, the menu key or Shift+F10 shows the actions, anything else does nothing", () => {
    expect(key({ key: "Enter" })).toBe("open");
    expect(key({ key: "Enter", shiftKey: true })).toBeNull();
    expect(key({ key: "ContextMenu" })).toBe("menu");
    expect(key({ key: "F10", shiftKey: true })).toBe("menu");
    expect(key({ key: "F10" })).toBeNull();
    expect(key({ key: " " })).toBeNull();
  });
});
