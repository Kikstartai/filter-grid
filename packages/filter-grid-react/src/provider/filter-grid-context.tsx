"use client";

import { createContext, use } from "react";

import type {
  BoardStore,
  BoardMove,
  CountStore,
  DataSource,
  RowStore,
  FieldOption,
  GridRow,
  GridDisplay,
  GridLayout,
  GridStateHandle,
  GroupStore,
  HistoryWrite,
  LabelStore,
  OpenRowStore,
  PanelStore,
  QueryAction,
  QueryScope,
  QueryStore,
  RefusalStore,
  RowMove,
  RowPanelStore,
  SelectionStore,
  Store,
  TotalStore,
  ViewNameProblem,
  BaseGridDef,
} from "@kikstart/filter-grid";

import type { ColumnStore } from "@kikstart/filter-grid";
import type { SavedViewStore } from "@kikstart/filter-grid";

export interface FilterGridState {
  query: QueryStore;
  rows: RowStore;
  count: CountStore;
  total: TotalStore;
  label: LabelStore;
  columns: ColumnStore;
  floors: Store<Record<string, number>>;
  views: SavedViewStore;
  selection: SelectionStore;
  board: Store<BoardStore | null>;
  groups: Store<GroupStore | null>;
  refusal: RefusalStore;
  sidebar: PanelStore;
  rowPanel: RowPanelStore;
  openRow: OpenRowStore;
}

export interface FilterGridActions {
  dispatch: (action: QueryAction) => void;
  loadMore: () => void;
  retryMore: () => void;
  setDisplay: (layout: GridDisplay, historyWrite?: HistoryWrite) => void;
  endSearchRun: () => void;
  setEdit: (edit: boolean) => void;
  rememberLabel: (field: string, value: string, label: string) => void;
  loadOptions: (
    field: string,
    text: string,
    signal: AbortSignal,
  ) => Promise<FieldOption[]>;
  moveRow: (board: BoardStore, move: BoardMove) => Promise<GridRow>;
  fetchExport: (columns: string[], fileName: string) => Promise<void>;
  clearSelection: () => void;
  reorderRow: (move: RowMove) => Promise<void>;
  saveView: (name: string) => Promise<ViewNameProblem | null>;
  applyView: (id: string) => Promise<void>;
  applyPresetView: (id: string) => Promise<void>;
  renameView: (id: string, name: string) => Promise<ViewNameProblem | null>;
  deleteView: (id: string) => Promise<void>;
  saveOverView: (id: string) => Promise<void>;
  refresh: () => void;
  patchRows: (rows: GridRow[]) => void;
  removeRows: (keys: string[]) => void;
}

export interface FilterGridMeta {
  def: BaseGridDef;
  source: DataSource;
  scope: QueryScope | null;
  // The memory source checks the same fields, but a server grid edits only when it can save too.
  editable: string[];
  editLimit: number;
  urlPrefix: string;
  initialLayout: GridLayout;
  gridState: GridStateHandle;
}

export interface FilterGridContextValue {
  state: FilterGridState;
  actions: FilterGridActions;
  meta: FilterGridMeta;
}

export const FilterGridContext = createContext<FilterGridContextValue | null>(
  null,
);

function useFilterGrid(): FilterGridContextValue {
  const value = use(FilterGridContext);
  if (!value) {
    throw new Error("useFilterGrid needs a FilterGridProvider above it");
  }
  return value;
}

export function useFilterGridState(): FilterGridState {
  return useFilterGrid().state;
}

export function useFilterGridActions(): FilterGridActions {
  return useFilterGrid().actions;
}

export function useFilterGridMeta(): FilterGridMeta {
  return useFilterGrid().meta;
}
