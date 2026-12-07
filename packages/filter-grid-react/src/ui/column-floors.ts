import type { BaseFieldDef } from "@kikstart/filter-grid";

const LABEL_CHAR_WIDTH = 10;
const HEADER_CHROME_WIDTH = 60;
const FLOOR_SCOPES = "[data-part=grid-header], .qg-total-row, .qg-group-row";

const FLOOR_TARGETS = [
  {
    text: ".qg-header-label",
    cell: "[data-header]",
    key: "header",
  },
  {
    text: ".qg-total-value",
    cell: ".qg-cell[data-total-field]",
    key: "totalField",
  },
] as const;

function measureTextWidth(element: HTMLElement): number {
  const range = document.createRange();
  range.selectNodeContents(element);
  return Math.ceil(range.getBoundingClientRect().width);
}

// A label grows into its cell's free space, so what a cell needs is its chrome (the cell less the label's box) plus the text's own width, the same whether the text is cut or not.
export function measureColumnFloors(root: HTMLElement): Record<string, number> {
  const floors: Record<string, number> = {};
  for (const target of FLOOR_TARGETS) {
    for (const cell of root.querySelectorAll<HTMLElement>(target.cell)) {
      const text = cell.querySelector<HTMLElement>(target.text);
      const key = cell.dataset[target.key];
      if (!text || key === undefined) {
        continue;
      }
      const chrome = cell.offsetWidth - text.getBoundingClientRect().width;
      const needed = Math.ceil(chrome + measureTextWidth(text));
      floors[key] = Math.max(floors[key] ?? 0, needed);
    }
  }
  return floors;
}

function isFloorMutation(record: MutationRecord): boolean {
  const target =
    record.target instanceof Element
      ? record.target
      : record.target.parentElement;
  return target?.closest(FLOOR_SCOPES) != null;
}

// Sums and group rows arrive without the grid frame drawing again, so the grid measures again after a change to its header, totals or group rows, or a font load, once per frame.
export function observeColumnFloors(
  root: HTMLElement,
  measure: () => void,
): () => void {
  let frame: number | null = null;
  const schedule = () => {
    frame ??= requestAnimationFrame(() => {
      frame = null;
      measure();
    });
  };
  const observer = new MutationObserver((records) => {
    if (records.some(isFloorMutation)) {
      schedule();
    }
  });
  observer.observe(root, {
    subtree: true,
    childList: true,
    characterData: true,
  });
  document.fonts.addEventListener("loadingdone", schedule);
  measure();
  return () => {
    observer.disconnect();
    document.fonts.removeEventListener("loadingdone", schedule);
    if (frame !== null) {
      cancelAnimationFrame(frame);
    }
  };
}

// The server cannot measure text, so a header starts wide enough for its label at a generous character width beside its padding, sort arrow and menu button.
function estimateHeaderFloor(field: BaseFieldDef): number {
  return Math.ceil(field.label.length * LABEL_CHAR_WIDTH + HEADER_CHROME_WIDTH);
}

export function resolveColumnFloors(
  fields: BaseFieldDef[],
  measured: Record<string, number>,
): Record<string, number> {
  return Object.fromEntries(
    fields.map((field) => [
      field.key,
      Math.max(estimateHeaderFloor(field), measured[field.key] ?? 0),
    ]),
  );
}

export function isSameFloors(
  a: Record<string, number>,
  b: Record<string, number>,
): boolean {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => a[key] === b[key])
  );
}
