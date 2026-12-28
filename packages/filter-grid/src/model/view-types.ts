import type { BaseGridDef } from "./grid-def.ts";
import type { Problem } from "./problems.ts";

export type GridViewType = "table" | "list" | "cards" | "board";

export interface ViewTypeTraits {
  columns: boolean;
  grouping: boolean;
  editing: boolean;
  reads: "rows" | "lanes";
}

// What each view type supports, stated once: every control and store that depends on the view type reads it here.
export const VIEW_TYPES: Record<GridViewType, ViewTypeTraits> = {
  table: { columns: true, grouping: true, editing: true, reads: "rows" },
  list: { columns: false, grouping: false, editing: false, reads: "rows" },
  cards: { columns: false, grouping: false, editing: false, reads: "rows" },
  board: { columns: false, grouping: false, editing: false, reads: "lanes" },
};

const PLAIN_VIEW_TYPES: GridViewType[] = ["table"];

interface OfferedViewTypes {
  viewTypes: GridViewType[];
}

export function isGridViewType(value: unknown): value is GridViewType {
  return typeof value === "string" && Object.hasOwn(VIEW_TYPES, value);
}

export function listDefViewTypes(def: BaseGridDef): GridViewType[] {
  return def.viewTypes ?? PLAIN_VIEW_TYPES;
}

// A view type that reads lanes is left out when the source answers none.
export function listSourceViewTypes(
  viewTypes: GridViewType[],
  hasLanes: boolean,
): GridViewType[] {
  const answered = viewTypes.filter(
    (viewType) => hasLanes || VIEW_TYPES[viewType].reads === "rows",
  );
  return answered.length > 0 ? answered : PLAIN_VIEW_TYPES;
}

export function normalizeViewType(
  { viewTypes }: OfferedViewTypes,
  value: unknown,
  fallback?: GridViewType,
): GridViewType {
  const offered = (wanted: unknown) =>
    viewTypes.find((viewType) => viewType === wanted);
  return offered(value) ?? offered(fallback) ?? viewTypes[0];
}

export function getEditViewType({
  viewTypes,
}: OfferedViewTypes): GridViewType | null {
  return viewTypes.find((viewType) => VIEW_TYPES[viewType].editing) ?? null;
}

export function validateViewTypes(def: BaseGridDef): Problem | null {
  const viewTypes: unknown[] = listDefViewTypes(def);
  const invalid = viewTypes.find(
    (viewType, at) =>
      !isGridViewType(viewType) ||
      viewTypes.indexOf(viewType) !== at ||
      (VIEW_TYPES[viewType].reads === "lanes" && def.laneField === undefined),
  );
  if (viewTypes.length > 0 && invalid === undefined) {
    return null;
  }
  return {
    code: "invalid_view_type",
    params: { grid: def.id, viewType: String(invalid ?? "") },
  };
}
