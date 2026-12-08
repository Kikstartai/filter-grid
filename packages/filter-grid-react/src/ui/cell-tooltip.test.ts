import { afterAll, beforeAll, describe, expect, jest, test } from "bun:test";
import type { FocusEvent, PointerEvent } from "react";

import { createCellTooltip, type CellTooltip } from "./cell-tooltip.tsx";

interface FakeBox {
  scrollWidth: number;
  clientWidth: number;
}

class FakeElement {
  scrollWidth = 0;
  clientWidth = 0;
  isConnected = true;
  text = "";
  shown = 0;
  parent: FakeElement | null = null;
  children: FakeElement[] = [];
  attributes = new Set<string>();
  focusVisible = false;

  // The tooltip reads a cell's text only to show it, so each read is one showing.
  get textContent(): string {
    this.shown += 1;
    return this.text;
  }

  closest<E>(selector: string): E | null {
    const name = selector.includes("data-reorder-handle")
      ? "data-reorder-handle"
      : "data-field";
    if (this.attributes.has(name)) {
      return this as unknown as E;
    }
    return this.parent?.closest<E>(selector) ?? null;
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }

  querySelectorAll(): FakeElement[] {
    return this.children;
  }

  matches(): boolean {
    return this.focusVisible;
  }
}

function fakeCell(
  text: string,
  box: FakeBox,
  inner: FakeBox | null = null,
): FakeElement {
  const cell = Object.assign(new FakeElement(), box, { text });
  cell.attributes.add("data-field");
  if (inner) {
    const child = Object.assign(new FakeElement(), inner);
    child.parent = cell;
    cell.children.push(child);
  }
  return cell;
}

const FITS = { scrollWidth: 80, clientWidth: 100 };
const CUT = { scrollWidth: 140, clientWidth: 100 };

function pointer(
  target: FakeElement | null,
  relatedTarget: FakeElement | null = null,
): PointerEvent {
  return { target, relatedTarget } as unknown as PointerEvent;
}

function focus(target: FakeElement): FocusEvent {
  return { target } as unknown as FocusEvent;
}

function hover(tooltip: CellTooltip, cell: FakeElement): void {
  tooltip.onPointerOver(pointer(cell));
  jest.advanceTimersByTime(500);
}

function focusFromKeys(tooltip: CellTooltip, cell: FakeElement): void {
  cell.focusVisible = true;
  page.activeElement = cell;
  tooltip.onFocus(focus(cell));
  jest.runOnlyPendingTimers();
}

const globals = globalThis as Record<string, unknown>;
const saved = { Element: globals.Element, document: globals.document };
const page = { activeElement: null as FakeElement | null };

beforeAll(() => {
  globals.Element = FakeElement;
  globals.document = page;
  jest.useFakeTimers();
});

afterAll(() => {
  jest.useRealTimers();
  globals.Element = saved.Element;
  globals.document = saved.document;
});

describe("the cell tooltip on hover", () => {
  test("a cut-off cell shows once the pointer has rested on it for half a second", () => {
    const tooltip = createCellTooltip();
    const cell = fakeCell("A very long name", CUT);
    tooltip.onPointerOver(pointer(cell));
    jest.advanceTimersByTime(499);
    expect(cell.shown).toBe(0);
    jest.advanceTimersByTime(1);
    expect(cell.shown).toBe(1);
  });

  test("a cell whose own box fits but whose content is cut off shows too", () => {
    const tooltip = createCellTooltip();
    const cell = fakeCell("Long", FITS, CUT);
    hover(tooltip, cell);
    expect(cell.shown).toBe(1);
  });

  test("the reorder handle inside a cut-off cell shows nothing", () => {
    const tooltip = createCellTooltip();
    const cell = fakeCell("A very long name", CUT);
    const handle = new FakeElement();
    handle.attributes.add("data-reorder-handle");
    handle.parent = cell;
    tooltip.onPointerOver(pointer(handle));
    jest.advanceTimersByTime(500);
    expect(cell.shown).toBe(0);
  });

  test("a cell that fits, a wrapped cell and a cell gone from the page show nothing", () => {
    const tooltip = createCellTooltip();
    const fits = fakeCell("Short", FITS, FITS);
    hover(tooltip, fits);
    const wrapped = fakeCell("Long", CUT);
    wrapped.attributes.add("data-wrap");
    hover(tooltip, wrapped);
    const gone = fakeCell("Long", CUT);
    tooltip.onPointerOver(pointer(gone));
    gone.isConnected = false;
    jest.advanceTimersByTime(500);
    expect([fits.shown, wrapped.shown, gone.shown]).toEqual([0, 0, 0]);
  });

  test("a pointer outside any cell starts nothing, and moving within the shown cell shows it once", () => {
    const tooltip = createCellTooltip();
    tooltip.onPointerOver(pointer(null));
    const cell = fakeCell("Long", CUT);
    hover(tooltip, cell);
    hover(tooltip, cell);
    expect(cell.shown).toBe(1);
  });

  test("moving on to another cell before the delay shows only the last one", () => {
    const tooltip = createCellTooltip();
    const first = fakeCell("First long", CUT);
    const second = fakeCell("Second long", CUT);
    tooltip.onPointerOver(pointer(first));
    jest.advanceTimersByTime(300);
    hover(tooltip, second);
    expect([first.shown, second.shown]).toEqual([0, 1]);
  });

  test("leaving the cell before the delay cancels it, moving inside the cell does not", () => {
    const tooltip = createCellTooltip();
    const cell = fakeCell("Long", CUT, FITS);
    const inner = cell.children[0] ?? null;
    tooltip.onPointerOver(pointer(cell));
    tooltip.onPointerOut(pointer(cell, inner));
    jest.advanceTimersByTime(500);
    expect(cell.shown).toBe(1);
    const next = fakeCell("Long", CUT);
    tooltip.onPointerOver(pointer(next));
    tooltip.onPointerOut(pointer(next, null));
    jest.advanceTimersByTime(500);
    expect(next.shown).toBe(0);
  });

  test("once hidden, the same cell shows again on the next hover", () => {
    const tooltip = createCellTooltip();
    const cell = fakeCell("Long", CUT);
    hover(tooltip, cell);
    tooltip.onPointerOut(pointer(cell, null));
    hover(tooltip, cell);
    expect(cell.shown).toBe(2);
  });
});

describe("the cell tooltip on keyboard focus", () => {
  test("a cell focused from the keyboard shows at once, and after blur it can show again", () => {
    const tooltip = createCellTooltip();
    const cell = fakeCell("Long", CUT);
    focusFromKeys(tooltip, cell);
    expect(cell.shown).toBe(1);
    tooltip.onBlur(focus(cell));
    focusFromKeys(tooltip, cell);
    expect(cell.shown).toBe(2);
    page.activeElement = null;
  });

  test("a cell focused by a click shows nothing", () => {
    const tooltip = createCellTooltip();
    const cell = fakeCell("Long", CUT);
    tooltip.onFocus(focus(cell));
    jest.advanceTimersByTime(500);
    expect(cell.shown).toBe(0);
  });

  test("scrolling keeps the tooltip of the focused cell and hides it once focus moved away", () => {
    const tooltip = createCellTooltip();
    tooltip.onScroll();
    const cell = fakeCell("Long", CUT);
    focusFromKeys(tooltip, cell);
    tooltip.onScroll();
    hover(tooltip, cell);
    expect(cell.shown).toBe(1);
    page.activeElement = null;
    tooltip.onScroll();
    hover(tooltip, cell);
    expect(cell.shown).toBe(2);
  });

  test("scrolling hides the tooltip of a focused cell that left the page", () => {
    const tooltip = createCellTooltip();
    const cell = fakeCell("Long", CUT);
    focusFromKeys(tooltip, cell);
    cell.isConnected = false;
    tooltip.onScroll();
    cell.isConnected = true;
    hover(tooltip, cell);
    expect(cell.shown).toBe(2);
    page.activeElement = null;
  });
});
