import {
  planSortPress,
  type GridFilter,
  type SortDirection,
  type SortState,
} from "@kikstart/filter-grid";

export interface HeaderControls {
  readOnly?: Record<string, string>;
  sorts?: SortState[];
  sortableFields?: string[];
  addableSortFields?: string[];
  sortReasons?: Record<string, string>;
  onSortChange?: (field: string, direction: SortDirection) => void;
  onSortAdd?: (field: string, direction: SortDirection) => void;
  onSortRemove?: (field: string) => void;
  filters?: Record<string, GridFilter>;
  activeFilters?: string[];
  onPin?: (key: string, pinned: boolean) => void;
  onHide?: (key: string) => void;
  onResize: (key: string, width: number) => void;
  onReorder: (keys: string[]) => void;
}

export function listHeaderSorts(controls: HeaderControls): SortState[] {
  return controls.sorts ?? [];
}

export function pressNextSort(
  controls: HeaderControls,
  sorts: SortState[],
  field: string,
): void {
  const action = planSortPress(sorts, field);
  if (action.type === "removeSort") {
    controls.onSortRemove?.(field);
    return;
  }
  if (action.type === "addSort") {
    controls.onSortAdd?.(field, action.direction);
  }
}
