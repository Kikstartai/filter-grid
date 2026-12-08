import { describe, expect, test } from "bun:test";

import { readRowCommand } from "@kikstart/filter-grid/ui";

import type { GridRow, GridValue } from "@kikstart/filter-grid";

import {
  CardList,
  type CardListProps,
  type GridCardProps,
} from "./card-list.tsx";
import { renderGrid, renderLoaded } from "./grid.fixture.tsx";
import { TEST_FIELDS, TEST_ROWS } from "./fields.fixture.ts";
import {
  BoardColumns,
  StatusBoard,
  type BoardColumnsProps,
  type StatusBoardProps,
} from "./status-board.tsx";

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

function ProductCard({ row, title }: GridCardProps) {
  return (
    <section data-product={String(row.id)}>
      <h4>{title}</h4>
      <p data-product-region>{String(row.region)}</p>
    </section>
  );
}

function renderCustomCards(
  props: Partial<CardListProps> = {},
): Promise<string> {
  return renderLoaded(
    <CardList titleField="number" card={ProductCard} {...props} />,
    { queryString: "sort=created_at.asc" },
  );
}

describe("an application's card in the card list", () => {
  test("the card draws each row below the library's top bar, in place of the title, badge and details", async () => {
    const html = await renderCustomCards();
    expect(html.match(/data-product=/g)).toHaveLength(countCards(html));
    expect(html).toContain(
      '<div class="qg-card qg-card-custom"><div class="qg-card-head">',
    );
    expect(html).toContain('<section data-product="row-0"><h4>');
    expect(html).not.toContain("qg-badge");
    expect(html).not.toContain("qg-card-details");
  });

  test("its title is the library's open element for the row, through an href or a callback", async () => {
    const linked = await renderCustomCards({
      rowHref: (row: GridRow) => `/things/${row.id}`,
    });
    expect(linked).toContain(
      '<section data-product="row-0"><h4><a class="qg-row-open" href="/things/row-0" tabindex="-1" data-row-open="row-0">',
    );
    const opened = await renderCustomCards({ onRowOpen: noop });
    expect(opened.match(/data-row-open=/g)).toHaveLength(countCards(opened));
    const plain = await renderCustomCards();
    expect(plain).not.toContain("data-row-open");
  });

  test("selection, row actions and the card's name stay the library's", async () => {
    const html = await renderCustomCards({
      rowLabel: (row: GridRow) => String(row.name),
      rowActions: () => <span>Rename</span>,
    });
    const cards = countCards(html);
    expect(html.match(/data-select-row=/g)).toHaveLength(cards);
    expect(html.match(/data-row-actions=/g)).toHaveLength(cards);
    expect(html).toContain('aria-label="Actions for Name 0"');
    expect(html).toContain('aria-label="Name 0"');
    expect(html).toContain('data-part="list-selection"');
    expect(html.match(/<article[^>]*tabindex="0"/g)).toHaveLength(1);
  });

  test("a title field, or without a card a badge field, that names no field draws no cards", async () => {
    expect(countCards(await renderCustomCards({ titleField: "nope" }))).toBe(0);
    expect(countCards(await renderCards({ titleField: "nope" }))).toBe(0);
    expect(countCards(await renderCards({ badgeField: "nope" }))).toBe(0);
  });

  test("without a card the default card is unchanged", async () => {
    const html = await renderCards();
    expect(html).not.toContain("qg-card-custom");
    expect(html).toContain(
      '<div class="qg-card"><div class="qg-card-head"><span class="qg-row-check"',
    );
    expect(html).toContain('<div class="qg-card-title"><bdi>Number</bdi> ');
    expect(html).toContain('<span class="qg-badge" data-value="open">');
    expect(html).toContain('<dl class="qg-card-details">');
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

function renderColumns(props: Partial<BoardColumnsProps> = {}): string {
  const lanes = ["open", "done"].map((status) => ({
    id: status,
    label: status,
    count: null,
    rows: TEST_ROWS.filter((row) => row.status === status),
    hasNext: false,
    onEndReached: noop,
  }));
  return renderGrid(
    <BoardColumns
      lanes={lanes}
      fields={TEST_FIELDS}
      keyField="id"
      titleField="number"
      detailFields={["name"]}
      onMove={noop}
      canMove={() => true}
      {...props}
    />,
  );
}

describe("the board's cards", () => {
  test("each lane draws its loaded rows as cards in the first render", () => {
    const html = renderColumns();
    expect(countCards(html)).toBe(TEST_ROWS.length);
    expect(html).toContain('data-column="open"');
  });

  test("without a card the default draws the title and one line per detail field", () => {
    const html = renderColumns({ onRowOpen: noop });
    expect(html).not.toContain("qg-card-custom");
    expect(html).toContain(
      '<div class="qg-board-card-head"><span class="qg-row-check"',
    );
    expect(html).toContain('<div class="qg-board-card-title">');
    expect(html).toContain("<bdi>Number</bdi> <bdi>1,000</bdi>");
    expect(html).toContain(
      '<div class="qg-board-card-detail"><bdi>Name 0</bdi>',
    );
  });

  test("an application's card draws below the check and actions, with the title as the open element", () => {
    const html = renderColumns({
      card: ProductCard,
      rowLabel: (row: GridRow) => String(row.name),
      rowActions: () => <span>Rename</span>,
      rowHref: (row: GridRow) => `/things/${row.id}`,
    });
    const cards = countCards(html);
    expect(cards).toBe(TEST_ROWS.length);
    expect(html.match(/data-product=/g)).toHaveLength(cards);
    expect(html.match(/data-select-row=/g)).toHaveLength(cards);
    expect(html.match(/data-row-actions=/g)).toHaveLength(cards);
    expect(html).toContain('class="qg-board-card qg-card-custom"');
    expect(html).toContain('aria-label="Name 0"');
    expect(html).toContain(
      '<section data-product="row-0"><h4><a class="qg-row-open" href="/things/row-0" tabindex="-1" data-row-open="row-0"><bdi>1,000</bdi></a></h4>',
    );
    expect(html).not.toContain("qg-board-card-detail");
    expect(
      html.match(
        /role="listitem"[^>]*tabindex="0"|tabindex="0"[^>]*role="listitem"/g,
      ),
    ).toHaveLength(1);
  });

  test("the application's cells draw the title and details, as in the list", () => {
    const cells = {
      number: (value: GridValue) => <em data-number>{String(value)}</em>,
      name: (value: GridValue) => <em data-name>{String(value)}</em>,
    };
    expect(renderColumns({ cells })).toContain(
      '<em data-name="true">Name 0</em>',
    );
    expect(renderColumns({ card: ProductCard, cells })).toContain(
      '<h4><em data-number="true">1000</em></h4>',
    );
  });

  test("each card sits in a measured slot that carries the gap, with no fixed height", () => {
    const html = renderColumns({ card: ProductCard });
    expect(html).toContain('class="qg-board-slot"');
    expect(html).not.toMatch(/qg-board-card[^>]*height:/);
    expect(html).not.toContain("overflow:hidden");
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
