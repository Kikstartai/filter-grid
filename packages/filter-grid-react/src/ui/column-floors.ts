import { estimateHeaderWidth, type BaseFieldDef } from "@kikstart/filter-grid";

type Floors = Record<string, number>;

const FLOOR_SCOPES = "[data-part=grid-header], .fg-total-row, .fg-group-row";
const HEADER_CELLS = ["[data-header]", ".fg-header-label", "header"] as const;
const TOTAL_CELLS = [
  ".fg-total-row .fg-cell[data-total-field]",
  ".fg-total-value",
  "totalField",
] as const;
const GROUP_CELLS = [
  ".fg-group-row .fg-cell[data-total-field]",
  ".fg-total-value",
  "totalField",
] as const;

function measureTextWidth(element: HTMLElement): number {
  const range = document.createRange();
  range.selectNodeContents(element);
  return range.getBoundingClientRect().width;
}

function mergeFloors(a: Floors, b: Floors): Floors {
  const merged = { ...a };
  for (const [key, width] of Object.entries(b)) {
    merged[key] = Math.max(merged[key] ?? 0, width);
  }
  return merged;
}

// A label grows into its cell's free space, so what a cell needs is its chrome (the cell less the label's box) plus the text's own width, the same whether the text is cut or not.
function measureCells(
  root: HTMLElement,
  [cells, text, key]: readonly [string, string, string],
): Floors {
  const floors: Floors = {};
  for (const cell of root.querySelectorAll<HTMLElement>(cells)) {
    const label = cell.querySelector<HTMLElement>(text);
    const field = cell.dataset[key];
    if (!label || field === undefined) {
      continue;
    }
    const chrome = cell.offsetWidth - label.getBoundingClientRect().width;
    const needed = Math.ceil(chrome + measureTextWidth(label));
    floors[field] = Math.max(floors[field] ?? 0, needed);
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

// Sums and group rows arrive without the grid frame drawing again, so the grid measures again after a change to its header, totals or group rows, or a font load, once per frame; group rows scroll in and out, so their sums only ever raise a floor while the observer lives.
export function observeColumnFloors(
  root: HTMLElement,
  onFloors: (floors: Floors) => void,
): () => void {
  let groups: Floors = {};
  let frame: number | null = null;
  const measure = () => {
    groups = mergeFloors(groups, measureCells(root, GROUP_CELLS));
    const fresh = mergeFloors(
      measureCells(root, HEADER_CELLS),
      measureCells(root, TOTAL_CELLS),
    );
    onFloors(mergeFloors(fresh, groups));
  };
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

export function resolveColumnFloors(
  fields: BaseFieldDef[],
  measured: Floors,
): Floors {
  return Object.fromEntries(
    fields.map((field) => [
      field.key,
      Math.max(estimateHeaderWidth(field), measured[field.key] ?? 0),
    ]),
  );
}
