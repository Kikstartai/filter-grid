import type { BaseFieldDef } from "@kikstart/filter-grid";

const LABEL_CHAR_WIDTH = 10;
const HEADER_CHROME_WIDTH = 60;

const FLOOR_TARGETS = [
  {
    selector: "[data-header] .qg-header-label",
    owner: "[data-header]",
    key: "header",
  },
  {
    selector: '[data-total="live"]',
    owner: '[data-total="live"]',
    key: "totalField",
  },
] as const;

// A header label or a loaded sum wider than its cell asks for the cell's width plus what it lacks, read from the cells the browser drew.
export function resolveColumnFloors(
  root: HTMLElement,
  floors: Record<string, number>,
): Record<string, number> | null {
  let next: Record<string, number> | null = null;
  for (const target of FLOOR_TARGETS) {
    for (const element of root.querySelectorAll<HTMLElement>(target.selector)) {
      const owner = element.closest<HTMLElement>(target.owner);
      const key = owner?.dataset[target.key];
      const extra = element.scrollWidth - element.clientWidth;
      if (!owner || key === undefined || extra <= 0) {
        continue;
      }
      const floor = owner.offsetWidth + extra;
      if (floor > (next?.[key] ?? floors[key] ?? 0)) {
        next = { ...(next ?? floors), [key]: floor };
      }
    }
  }
  return next;
}

// Sums and group rows arrive without the grid frame drawing again, so the grid measures again after any change under it, once per frame.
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
  const observer = new MutationObserver(schedule);
  observer.observe(root, {
    subtree: true,
    childList: true,
    characterData: true,
  });
  measure();
  return () => {
    observer.disconnect();
    if (frame !== null) {
      cancelAnimationFrame(frame);
    }
  };
}

// The server cannot measure text, so a header starts wide enough for its label at a generous character width beside its padding, sort arrow and menu button; the browser's measure only ever raises it.
export function estimateHeaderFloors(
  fields: BaseFieldDef[],
): Record<string, number> {
  return Object.fromEntries(
    fields.map((field) => [
      field.key,
      Math.ceil(field.label.length * LABEL_CHAR_WIDTH + HEADER_CHROME_WIDTH),
    ]),
  );
}
