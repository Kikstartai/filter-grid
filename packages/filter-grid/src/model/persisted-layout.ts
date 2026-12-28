import type { BaseFieldDef } from "./grid-def.ts";
import type { ColumnState } from "./saved-views.ts";
import type { GridViewType } from "./view-types.ts";

export type LayoutField = Pick<
  BaseFieldDef,
  "key" | "label" | "width" | "hidden" | "pinned"
>;

export interface GridColumn<F extends LayoutField = BaseFieldDef> {
  field: F;
  width: number;
  minWidth: number;
  pinned: boolean;
  start: number;
}

export interface RowPanelSize {
  width: number | null;
  expanded: boolean;
}

export type LayoutPart = "columns" | "sidebar" | "row-panel";

export interface LayoutUrl {
  viewTypeName: string;
  defaultViewType: GridViewType;
  renderedViewType: GridViewType;
  viewTypes: readonly GridViewType[];
  emptyViewType: GridViewType;
  editParam: [string, string];
  editViewType: GridViewType;
  names: string[];
  unsortedViewTypes: readonly GridViewType[];
}

export interface LayoutPlan {
  id: string;
  fields: LayoutField[];
  parts: LayoutPart[];
  url: LayoutUrl | null;
}

export interface SavedLayout {
  columns: ColumnState[] | null;
  sidebar: boolean | null;
  rowPanel: RowPanelSize | null;
}

export type LayoutVariables = Record<string, string>;

export type GridVariable =
  | "cols"
  | "pinned"
  | "sidebar"
  | "row-panel"
  | "frame"
  | "pending"
  | "switch"
  | "sort";

export type ColumnVariable =
  | "w"
  | "o"
  | "s"
  | "pin"
  | "p"
  | "d"
  | "b"
  | "h"
  | "g";

// The inline layout script is this function's own text, so it reaches nothing outside its body: no import, no module constant.
export function createPersistedLayout() {
  const COLUMN_MIN_WIDTH = 60;
  const COLUMN_MAX_WIDTH = 600;
  const COLUMN_DEFAULT_WIDTH = 150;
  const HEADER_LABEL_CHAR_WIDTH = 10;
  const HEADER_CHROME_WIDTH = 60;
  const ROW_PANEL_WIDTH = 420;
  const ROW_PANEL_WIDE_WIDTH = 720;

  function estimateHeaderWidth(field: Pick<LayoutField, "label">): number {
    return Math.ceil(
      field.label.length * HEADER_LABEL_CHAR_WIDTH + HEADER_CHROME_WIDTH,
    );
  }

  function clampWidth(width: number): number {
    return Math.min(
      COLUMN_MAX_WIDTH,
      Math.max(COLUMN_MIN_WIDTH, Math.round(width)),
    );
  }

  function defaultColumns(fields: LayoutField[]): ColumnState[] {
    return fields.map((field) => ({
      key: field.key,
      width: clampWidth(field.width ?? COLUMN_DEFAULT_WIDTH),
      visible: !field.hidden,
      pinned: field.pinned === true,
    }));
  }

  function normalizeColumn(
    fallback: ColumnState,
    stored: Partial<ColumnState>,
  ): ColumnState {
    return {
      key: fallback.key,
      width:
        typeof stored.width === "number" && Number.isFinite(stored.width)
          ? clampWidth(stored.width)
          : fallback.width,
      visible:
        typeof stored.visible === "boolean" ? stored.visible : fallback.visible,
      pinned:
        typeof stored.pinned === "boolean" ? stored.pinned : fallback.pinned,
    };
  }

  function normalizeColumns(
    fields: LayoutField[],
    stored: unknown,
  ): ColumnState[] | null {
    if (!Array.isArray(stored)) {
      return null;
    }
    const defaults = defaultColumns(fields);
    const known = stored.flatMap((item: unknown) => {
      const candidate = (
        typeof item === "object" && item !== null ? item : {}
      ) as Partial<ColumnState>;
      const fallback = defaults.find((column) => column.key === candidate.key);
      return fallback ? [normalizeColumn(fallback, candidate)] : [];
    });
    const unique = known.filter(
      (column, index) =>
        known.findIndex((other) => other.key === column.key) === index,
    );
    return [
      ...unique,
      ...defaults.filter(
        (column) => !unique.some((other) => other.key === column.key),
      ),
    ];
  }

  function resolveSavedColumns(
    fields: LayoutField[],
    stored: unknown,
  ): ColumnState[] {
    return normalizeColumns(fields, stored) ?? defaultColumns(fields);
  }

  function layoutColumns<F extends LayoutField>(
    fields: F[],
    columns: ColumnState[],
    floors: Record<string, number> = {},
  ): GridColumn<F>[] {
    const visible = columns.filter((column) => column.visible);
    const ordered = [
      ...visible.filter((column) => column.pinned),
      ...visible.filter((column) => !column.pinned),
    ];
    let start = 0;
    return ordered.flatMap((column) => {
      const field = fields.find((item) => item.key === column.key);
      if (!field) {
        return [];
      }
      const floor = Math.min(floors[column.key] ?? 0, COLUMN_MAX_WIDTH);
      const minWidth = Math.max(COLUMN_MIN_WIDTH, floor);
      const width = Math.max(column.width, minWidth);
      const placed = {
        field,
        width,
        minWidth,
        pinned: column.pinned,
        start: column.pinned ? start : 0,
      };
      start += column.pinned ? width : 0;
      return [placed];
    });
  }

  function listEstimatedFloors(fields: LayoutField[]): Record<string, number> {
    return Object.fromEntries(
      fields.map((field) => [field.key, estimateHeaderWidth(field)]),
    );
  }

  function normalizeSidebarOpen(value: unknown): boolean | null {
    return typeof value === "boolean" ? value : null;
  }

  function normalizeRowPanelSize(value: unknown): RowPanelSize | null {
    if (typeof value !== "object" || value === null) {
      return null;
    }
    const { width, expanded } = value as Record<string, unknown>;
    const sized =
      width === null || (typeof width === "number" && Number.isFinite(width));
    if (!sized || typeof expanded !== "boolean") {
      return null;
    }
    return { width: width as number | null, expanded };
  }

  function resolveRowPanelWidth(size: RowPanelSize): number {
    if (size.width !== null) {
      return size.width;
    }
    return size.expanded ? ROW_PANEL_WIDE_WIDTH : ROW_PANEL_WIDTH;
  }

  function layoutStorageKey(id: string, part: LayoutPart): string {
    return `filter-grid:${id}:${part}`;
  }

  function readStoredValue(key: string): unknown {
    if (typeof window === "undefined") {
      return null;
    }
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as unknown) : null;
    } catch {
      return null;
    }
  }

  function toVariableName(text: string): string {
    return text.replace(
      /[^a-zA-Z0-9-]/g,
      (char) => `_${char.charCodeAt(0).toString(16)}_`,
    );
  }

  function toLayoutPrefix(id: string): string {
    return `--fg-${toVariableName(id)}`;
  }

  function columnVariable(
    prefix: string,
    key: string,
    name: ColumnVariable,
  ): string {
    return `${prefix}-${toVariableName(key)}-${name}`;
  }

  function gridVariable(prefix: string, name: GridVariable): string {
    return `${prefix}--${name}`;
  }

  function sidebarDisplay(open: boolean): string {
    return open ? "block" : "none";
  }

  function listColumnVariables(
    prefix: string,
    fields: LayoutField[],
    columns: ColumnState[],
  ): LayoutVariables {
    const placed = layoutColumns(fields, columns, listEstimatedFloors(fields));
    const variables: LayoutVariables = {};
    let total = 0;
    let pinnedWidth = 0;
    for (const field of fields) {
      const index = placed.findIndex(
        (column) => column.field.key === field.key,
      );
      const column = placed[index];
      const state = columns.find((item) => item.key === field.key);
      const pinned = column?.pinned === true;
      const set = (name: ColumnVariable, value: string) => {
        variables[columnVariable(prefix, field.key, name)] = value;
      };
      set("w", `${column?.width ?? state?.width ?? COLUMN_DEFAULT_WIDTH}px`);
      set("o", String(column ? index + 1 : placed.length + 1));
      set("s", `${column?.start ?? 0}px`);
      set("pin", pinned ? "1" : "0");
      set("p", pinned ? "sticky" : "relative");
      set("d", column ? "flex" : "none");
      set("b", column ? "block" : "none");
      set("h", column ? "none" : "flex");
      set("g", index === 0 ? "inline-flex" : "none");
      total += column?.width ?? 0;
      pinnedWidth += pinned ? column.width : 0;
    }
    variables[gridVariable(prefix, "cols")] = `${total}px`;
    variables[gridVariable(prefix, "pinned")] = `${pinnedWidth}px`;
    return variables;
  }

  function listLayoutVariables(
    plan: Pick<LayoutPlan, "id" | "fields">,
    saved: SavedLayout,
  ): LayoutVariables {
    const prefix = toLayoutPrefix(plan.id);
    const variables: LayoutVariables = saved.columns
      ? listColumnVariables(prefix, plan.fields, saved.columns)
      : {};
    if (saved.sidebar !== null) {
      variables[gridVariable(prefix, "sidebar")] = sidebarDisplay(
        saved.sidebar,
      );
    }
    if (saved.rowPanel) {
      variables[gridVariable(prefix, "row-panel")] =
        `${resolveRowPanelWidth(saved.rowPanel)}px`;
    }
    return variables;
  }

  function listPendingVariables(
    { id, url }: Pick<LayoutPlan, "id" | "url">,
    search: string,
  ): LayoutVariables {
    if (!url) {
      return {};
    }
    const params = new URLSearchParams(search);
    const value = params.get(url.viewTypeName);
    const [editName, editOn] = url.editParam;
    const named = url.names.some((name) => params.has(name));
    const editing = params.get(editName) === editOn;
    let fallback = url.emptyViewType;
    if (named) {
      fallback = editing ? url.editViewType : url.defaultViewType;
    }
    const viewType = url.viewTypes.find((item) => item === value) ?? fallback;
    if (viewType === url.renderedViewType) {
      return {};
    }
    const prefix = toLayoutPrefix(id);
    const variables: LayoutVariables = {
      [gridVariable(prefix, "frame")]: "none",
      [gridVariable(prefix, "pending")]: "flex",
      [gridVariable(prefix, "switch")]: "hidden",
    };
    if (url.unsortedViewTypes.includes(viewType)) {
      variables[gridVariable(prefix, "sort")] = "none";
    }
    return variables;
  }

  function clearPendingLayout(id: string): void {
    const prefix = toLayoutPrefix(id);
    for (const name of ["frame", "pending", "switch", "sort"] as const) {
      document.documentElement.style.removeProperty(gridVariable(prefix, name));
    }
  }

  function readSavedLayout(plan: LayoutPlan): SavedLayout {
    const stored = (part: LayoutPart) =>
      plan.parts.includes(part)
        ? readStoredValue(layoutStorageKey(plan.id, part))
        : null;
    return {
      columns: normalizeColumns(plan.fields, stored("columns")),
      sidebar: normalizeSidebarOpen(stored("sidebar")),
      rowPanel: normalizeRowPanelSize(stored("row-panel")),
    };
  }

  function applySavedLayout(script: Element | null): void {
    const data =
      script instanceof HTMLElement ? script.dataset.filterGrid : undefined;
    if (!data) {
      return;
    }
    const plan = JSON.parse(data) as LayoutPlan;
    const variables = {
      ...listLayoutVariables(plan, readSavedLayout(plan)),
      ...listPendingVariables(plan, window.location.search),
    };
    const { style } = document.documentElement;
    for (const [name, value] of Object.entries(variables)) {
      style.setProperty(name, value);
    }
  }

  return {
    COLUMN_MIN_WIDTH,
    COLUMN_MAX_WIDTH,
    COLUMN_DEFAULT_WIDTH,
    ROW_PANEL_WIDTH,
    ROW_PANEL_WIDE_WIDTH,
    estimateHeaderWidth,
    clampWidth,
    defaultColumns,
    normalizeColumns,
    resolveSavedColumns,
    layoutColumns,
    listEstimatedFloors,
    normalizeSidebarOpen,
    normalizeRowPanelSize,
    resolveRowPanelWidth,
    layoutStorageKey,
    readStoredValue,
    toLayoutPrefix,
    columnVariable,
    gridVariable,
    sidebarDisplay,
    listLayoutVariables,
    clearPendingLayout,
    applySavedLayout,
  };
}

export const PERSISTED_LAYOUT = createPersistedLayout();

export const PERSISTED_LAYOUT_SCRIPT = `(${createPersistedLayout.toString()})().applySavedLayout(document.currentScript)`;
