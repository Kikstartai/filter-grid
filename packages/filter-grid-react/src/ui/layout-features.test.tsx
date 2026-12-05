import { describe, expect, test } from "bun:test";

import { readRowCommand } from "@kikstart/filter-grid/ui";

import { CardList, type CardListProps } from "./card-list.tsx";
import { renderGrid, renderLoaded } from "./grid.fixture.tsx";
import { StatusBoard, type StatusBoardProps } from "./status-board.tsx";

const noop = () => undefined;

function countCards(html: string): number {
  return html.match(/data-card=/g)?.length ?? 0;
}

function renderCards(props: Partial<CardListProps> = {}): Promise<string> {
  return renderLoaded(
    <CardList titleField="number" badgeField="status" {...props} />,
    { queryString: "sort=created_at.asc" },
  );
}

function renderBoard(props: Partial<StatusBoardProps> = {}): string {
  return renderGrid(
    <StatusBoard
      titleField="number"
      detailFields={["name"]}
      transitions={[["open", "done"]]}
      {...props}
    />,
  );
}

describe("selection in the card list", () => {
  test("each card has a check, and the bar is there, hidden while nothing is selected", async () => {
    const html = await renderCards();
    expect(html.match(/data-select-row=/g)).toHaveLength(countCards(html));
    expect(html).toContain('role="checkbox"');
    expect(html).toContain('aria-checked="false"');
    expect(html).toContain('data-part="list-selection"');
    expect(html).toContain('class="qg-selection qg-selection-empty"');
    expect(html).toContain("<bdi>Clear selection</bdi>");
    expect(html).not.toContain("data-select-matching");
  });

  test("a host puts its bulk actions in the bar", async () => {
    const html = await renderCards({
      selectionActions: <span data-bulk>Archive</span>,
    });
    expect(html).toContain(
      '<span class="qg-selection-actions"><span data-bulk="true">Archive</span></span>',
    );
  });

  test("the cards are one tab stop, each named for its row", async () => {
    const html = await renderCards({ rowLabel: (row) => String(row.name) });
    expect(html).toContain('aria-label="Name 0"');
    expect(html.match(/<article[^>]*tabindex="0"/g)).toHaveLength(1);
  });
});

describe("open and actions in the card list", () => {
  test("with an href the title is a link kept out of the tab order, and an unsafe one is plain", async () => {
    const html = await renderCards({ rowHref: (row) => `/things/${row.id}` });
    expect(html).toContain(
      '<a class="qg-row-open" href="/things/row-0" tabindex="-1" data-row-open="row-0">',
    );
    expect(html.match(/data-row-open=/g)).toHaveLength(countCards(html));
    const unsafe = await renderCards({ rowHref: () => "javascript:alert(1)" });
    expect(unsafe).not.toContain("data-row-open");
  });

  test("with a callback alone the title is a button, and without either it is plain", async () => {
    expect(await renderCards({ onRowOpen: noop })).toContain(
      'data-row-open="row-0"',
    );
    const plain = await renderCards();
    expect(plain).not.toContain("data-row-open");
    expect(plain).not.toContain("data-row-actions");
  });

  test("row actions add one trigger a card, named for its row", async () => {
    const html = await renderCards({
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
