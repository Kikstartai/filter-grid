import type {
  GridFilter,
  SortDirection,
  SortState,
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

export function flip(direction: SortDirection | null): SortDirection {
  return direction === "desc" ? "asc" : "desc";
}

// A further sort column cycles with Shift: added the way the first runs, then turned, then removed.
export function pressNextSort(
  controls: HeaderControls,
  sorts: SortState[],
  field: string,
): void {
  const [first, ...thenBy] = sorts;
  const known = thenBy.find((sort) => sort.field === field);
  if (known && first && known.direction !== first.direction) {
    controls.onSortRemove?.(field);
    return;
  }
  const direction = sorts.find((sort) => sort.field === field)?.direction;
  controls.onSortAdd?.(
    field,
    direction ? flip(direction) : (first?.direction ?? "asc"),
  );
}
