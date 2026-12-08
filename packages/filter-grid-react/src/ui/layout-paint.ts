import type { CSSProperties } from "react";

import {
  PERSISTED_LAYOUT,
  type BaseFieldDef,
  type BaseGridDef,
  type ColumnVariable,
  type ColumnState,
  type GridColumn,
  type LayoutVariables,
} from "@kikstart/filter-grid";

export interface LayoutPaint {
  prefix: string;
  fallback: LayoutVariables;
}

export interface CellPlacement {
  pinStart: number;
  zIndex: number;
  display: "flex" | "block";
}

export const TRAIL_ORDER = 1_000_000;

export function createLayoutPaint(
  def: BaseGridDef,
  columns: ColumnState[],
): LayoutPaint {
  const { listLayoutVariables, toLayoutPrefix } = PERSISTED_LAYOUT;
  return {
    prefix: toLayoutPrefix(def.id),
    fallback: listLayoutVariables(def, {
      columns,
      sidebar: null,
      rowPanel: null,
    }),
  };
}

function readVariable(paint: LayoutPaint, name: string): string {
  return `var(${name}, ${paint.fallback[name]})`;
}

// Every field, the shown ones in their order first, so the server's HTML holds a cell the saved layout may show.
export function listPaintColumns(
  fields: BaseFieldDef[],
  columns: ColumnState[],
  floors: Record<string, number>,
): GridColumn[] {
  const { layoutColumns, COLUMN_MIN_WIDTH } = PERSISTED_LAYOUT;
  const shown = layoutColumns(fields, columns, floors);
  const rest = columns.flatMap((column) => {
    const field = fields.find((item) => item.key === column.key);
    if (!field || shown.some((placed) => placed.field === field)) {
      return [];
    }
    return [
      {
        field,
        width: column.width,
        minWidth: COLUMN_MIN_WIDTH,
        pinned: false,
        start: 0,
      },
    ];
  });
  return [...shown, ...rest];
}

export function columnStyle(
  column: GridColumn,
  place: CellPlacement,
  paint: LayoutPaint | null,
): CSSProperties {
  if (!paint) {
    return {
      width: column.width,
      position: column.pinned ? "sticky" : undefined,
      zIndex: column.pinned ? place.zIndex : undefined,
      insetInlineStart: column.pinned
        ? place.pinStart + column.start
        : undefined,
    };
  }
  const read = (name: ColumnVariable) =>
    readVariable(
      paint,
      PERSISTED_LAYOUT.columnVariable(paint.prefix, column.field.key, name),
    );
  return {
    width: read("w"),
    order: read("o"),
    display: read(place.display === "flex" ? "d" : "b"),
    position: read("p") as CSSProperties["position"],
    background: "inherit",
    zIndex: `calc(${read("pin")} * ${place.zIndex})`,
    insetInlineStart: `calc(${read("pin")} * (${place.pinStart}px + ${read("s")}))`,
  };
}

type GridVariable = Parameters<typeof PERSISTED_LAYOUT.gridVariable>[1];

export function readGridVariable(
  id: string,
  name: GridVariable,
  fallback?: string,
): string {
  const { gridVariable, toLayoutPrefix } = PERSISTED_LAYOUT;
  const variable = gridVariable(toLayoutPrefix(id), name);
  return fallback === undefined
    ? `var(${variable})`
    : `var(${variable}, ${fallback})`;
}

export function hiddenTotalDisplay(
  key: string,
  paint: LayoutPaint | null,
): string {
  if (!paint) {
    return "flex";
  }
  return readVariable(
    paint,
    PERSISTED_LAYOUT.columnVariable(paint.prefix, key, "h"),
  );
}

function sumWidths(columns: GridColumn[]): number {
  return columns.reduce((sum, column) => sum + column.width, 0);
}

export function resolveRowWidth(
  fixed: number,
  columns: GridColumn[],
  paint: LayoutPaint | null,
): number | string {
  if (!paint) {
    return fixed + sumWidths(columns);
  }
  const name = PERSISTED_LAYOUT.gridVariable(paint.prefix, "cols");
  return `calc(${fixed}px + ${readVariable(paint, name)})`;
}

export function resolvePinnedEnd(
  pinStart: number,
  columns: GridColumn[],
  paint: LayoutPaint | null,
): number | string {
  if (!paint) {
    return pinStart + sumWidths(columns.filter((column) => column.pinned));
  }
  const name = PERSISTED_LAYOUT.gridVariable(paint.prefix, "pinned");
  return `calc(${pinStart}px + ${readVariable(paint, name)})`;
}
