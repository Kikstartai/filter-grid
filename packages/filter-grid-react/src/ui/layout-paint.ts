import type { CSSProperties } from "react";

import {
  LAYOUT_KERNEL,
  type BaseFieldDef,
  type BaseGridDef,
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
  header?: boolean;
}

export const TRAIL_ORDER = 1_000_000;

export function createLayoutPaint(
  def: BaseGridDef,
  columns: ColumnState[],
): LayoutPaint {
  const { listLayoutVariables, toLayoutPrefix } = LAYOUT_KERNEL;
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
  const { layoutColumns, COLUMN_MIN_WIDTH } = LAYOUT_KERNEL;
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
      position: column.pinned
        ? "sticky"
        : place.header
          ? "relative"
          : undefined,
      zIndex: column.pinned ? place.zIndex : undefined,
      insetInlineStart: column.pinned
        ? place.pinStart + column.start
        : undefined,
    };
  }
  const read = (name: "w" | "o" | "s" | "pin" | "p" | "d" | "b") =>
    readVariable(
      paint,
      LAYOUT_KERNEL.columnVariable(paint.prefix, column.field.key, name),
    );
  return {
    width: read("w"),
    order: read("o"),
    display: read(place.display === "flex" ? "d" : "b"),
    position: read("p") as CSSProperties["position"],
    zIndex: `calc(${read("pin")} * ${place.zIndex})`,
    insetInlineStart: `calc(${read("pin")} * (${place.pinStart}px + ${read("s")}))`,
  };
}

export function isPaintedShown(
  column: GridColumn,
  paint: LayoutPaint | null,
): boolean {
  if (!paint) {
    return true;
  }
  const name = LAYOUT_KERNEL.columnVariable(
    paint.prefix,
    column.field.key,
    "d",
  );
  return paint.fallback[name] !== "none";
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
  const name = LAYOUT_KERNEL.gridVariable(paint.prefix, "cols");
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
  const name = LAYOUT_KERNEL.gridVariable(paint.prefix, "pinned");
  return `calc(${pinStart}px + ${readVariable(paint, name)})`;
}
