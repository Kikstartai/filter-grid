import { createVirtualizer } from "@ui-sdk/core";

import { readRowKey, type GridRow } from "../model/grid-def.ts";

export const CARD_ESTIMATE = 92;

const CARD_BREAKPOINTS = [640, 1024, 1440];

export const DEFAULT_CARD_COLUMNS = CARD_BREAKPOINTS.length + 1;

export function fitCardColumns(inlineSize: number): number {
  return 1 + CARD_BREAKPOINTS.filter((min) => inlineSize >= min).length;
}

export function resolveCardColumns(fit: number, max: number): number {
  const cap = Number.isFinite(max) ? Math.floor(max) : DEFAULT_CARD_COLUMNS;
  return Math.max(1, Math.min(fit, cap));
}

export interface CardWindow {
  rows: GridRow[];
  onEndReached: () => void;
  keyField?: string;
  columns: number;
}

export function createCardVirtualizer(read: () => CardWindow) {
  return createVirtualizer({
    count: () => Math.ceil(read().rows.length / read().columns),
    estimate: () => CARD_ESTIMATE,
    key: (line) => {
      const { rows, columns, keyField } = read();
      const row = rows[line * columns];
      // The column count is part of the key, so a line whose first card stays put is still measured again after a column change.
      return `${columns}:${row ? readRowKey({ key: keyField }, row) : line}`;
    },
    overscan: 4,
    endThreshold: 20,
    onEnd: () => read().onEndReached(),
  });
}

export type CardVirtualizer = ReturnType<typeof createCardVirtualizer>;
