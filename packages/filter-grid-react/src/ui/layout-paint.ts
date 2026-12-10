import type { CSSProperties } from "react";

import {
  COLUMN_MIN_WIDTH,
  columnVariable,
  gridVariable,
  layoutColumns,
  listColumnVariables,
  toColumnPrefix,
  toLayoutPrefix,
  viewVariable,
  type BaseFieldDef,
  type BaseGridDef,
  type ColumnVariable,
  type ColumnState,
  type GridColumn,
  type GridDisplay,
  type GridVariable,
  type LayoutVariables,
  type ViewVariable,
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

export const SELECT_COLUMN_WIDTH = 40;

export const STICKY_CELL_STYLE: CSSProperties = {
  position: "sticky",
  zIndex: 1,
  display: "flex",
  flexShrink: 0,
  boxSizing: "border-box",
};

export const HEADER_CELL_STYLE: CSSProperties = {
  ...STICKY_CELL_STYLE,
  zIndex: 3,
};

export function trailCellStyle(
  width: number,
  base: CSSProperties = STICKY_CELL_STYLE,
): CSSProperties {
  return { ...base, insetInlineEnd: 0, width, order: TRAIL_ORDER };
}

export function createLayoutPaint(
  def: BaseGridDef,
  columns: ColumnState[],
): LayoutPaint {
  const prefix = toColumnPrefix(def);
  return { prefix, fallback: listColumnVariables(prefix, def.fields, columns) };
}

function toCssVariable(name: string, fallback?: string): string {
  return fallback === undefined ? `var(${name})` : `var(${name}, ${fallback})`;
}

function readVariable(paint: LayoutPaint, name: string): string {
  return toCssVariable(name, paint.fallback[name]);
}

// Every field, the shown ones in their order first, so the server's HTML holds a cell the saved layout may show.
export function listPaintColumns(
  fields: BaseFieldDef[],
  columns: ColumnState[],
  floors: Record<string, number>,
): GridColumn[] {
  const rest = columns.flatMap((column) => {
    const field = fields.find((item) => item.key === column.key);
    if (!field || column.visible) {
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
  return [...layoutColumns(fields, columns, floors), ...rest];
}

export function columnStyle(
  column: GridColumn,
  place: CellPlacement,
  paint: LayoutPaint | null,
): CSSProperties {
  if (!paint) {
    return {
      flexShrink: 0,
      boxSizing: "border-box",
      width: column.width,
      position: column.pinned ? "sticky" : undefined,
      zIndex: column.pinned ? place.zIndex : undefined,
      insetInlineStart: column.pinned
        ? place.pinStart + column.start
        : undefined,
    };
  }
  const read = (name: ColumnVariable) =>
    readColumnVariable(paint, column.field.key, name);
  return {
    flexShrink: 0,
    boxSizing: "border-box",
    width: read("w"),
    order: read("o"),
    display: read(place.display === "flex" ? "d" : "b"),
    position: read("p") as CSSProperties["position"],
    background: "inherit",
    zIndex: `calc(${read("pin")} * ${place.zIndex})`,
    insetInlineStart: `calc(${read("pin")} * (${place.pinStart}px + ${read("s")}))`,
  };
}

export function readGridVariable(
  id: string,
  name: GridVariable,
  fallback?: string,
): string {
  return toCssVariable(gridVariable(toLayoutPrefix(id), name), fallback);
}

export function readViewVariable(
  urlPrefix: string,
  display: GridDisplay,
  name: ViewVariable,
  fallback: string,
): string {
  return toCssVariable(viewVariable(urlPrefix, display, name), fallback);
}

export function hiddenTotalDisplay(
  key: string,
  paint: LayoutPaint | null,
): string {
  if (!paint) {
    return "flex";
  }
  return readColumnVariable(paint, key, "h");
}

export function readColumnVariable(
  paint: LayoutPaint,
  key: string,
  name: ColumnVariable,
): string {
  return readVariable(paint, columnVariable(paint.prefix, key, name));
}

export function resolveColumnsEnd(
  start: number,
  columns: GridColumn[],
  part: "cols" | "pinned",
  paint: LayoutPaint | null,
): number | string {
  if (paint) {
    const name = gridVariable(paint.prefix, part);
    return `calc(${start}px + ${readVariable(paint, name)})`;
  }
  const counted =
    part === "pinned" ? columns.filter((column) => column.pinned) : columns;
  return counted.reduce((sum, column) => sum + column.width, start);
}
