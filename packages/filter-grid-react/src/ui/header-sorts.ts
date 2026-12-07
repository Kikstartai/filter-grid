import {
  planSortPress,
  type GridFilter,
  type SortDirection,
  type Sort,
} from "@kikstart/filter-grid";

export interface HeaderControls {
  readOnly?: Record<string, string>;
  sorts?: Sort[];
  sortableFields?: string[];
  addableSortFields?: string[];
  sortReasons?: Record<string, string>;
  onSortChange?: (field: string, direction: SortDirection) => void;
  onSortAdd?: (field: string, direction: SortDirection) => void;
  onSortRemove?: (field: string) => void;
  onSortPress?: (field: string) => void;
  filters?: Record<string, GridFilter>;
  activeFilters?: string[];
  filterClearReason?: string;
  onFilterClear?: (field: string) => void;
  groupFields?: string[];
  onGroup?: (field: string) => void;
  onPin?: (key: string, pinned: boolean) => void;
  onHide?: (key: string) => void;
  onResize: (key: string, width: number) => void;
  onReorder: (keys: string[]) => void;
}

export function listHeaderSorts(controls: HeaderControls): Sort[] {
  return controls.sorts ?? [];
}

export function pressNextSort(
  controls: HeaderControls,
  sorts: Sort[],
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
