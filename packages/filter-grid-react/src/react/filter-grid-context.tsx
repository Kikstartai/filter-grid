"use client";

import { createContext, use } from "react";

import type {
  BoardStore,
  BoardMove,
  CountStore,
  DataSource,
  FacetStore,
  FilterDef,
  RowStore,
  FieldOption,
  GridRow,
  GridLayout,
  HistoryWrite,
  LabelStore,
  QueryAction,
  QueryScope,
  QueryStore,
  RowMove,
  SortDef,
  Store,
  TotalStore,
  ViewNameProblem,
  BaseGridDef,
} from "@kikstart/filter-grid";

import type { ColumnStore } from "../components/column-state.ts";
import type { SavedViewStore } from "../components/saved-view-store.ts";

export interface SelectionState {
  ids: string[];
  allMatching: boolean;
  key: number;
}

export interface FilterGridState {
  query: QueryStore;
  rows: RowStore;
  count: CountStore;
  total: TotalStore;
  facet: FacetStore;
  label: LabelStore;
  columns: ColumnStore;
  views: SavedViewStore;
  selection: Store<SelectionState>;
}

export interface FilterGridActions {
  dispatch: (action: QueryAction) => void;
  loadMore: () => void;
  requestExact: () => void;
  setLayout: (layout: GridLayout, historyWrite?: HistoryWrite) => void;
  setEdit: (edit: boolean) => void;
  rememberLabel: (field: string, value: string, label: string) => void;
  loadOptions: (
    field: string,
    text: string,
    signal: AbortSignal,
  ) => Promise<FieldOption[]>;
  moveRow: (board: BoardStore, move: BoardMove) => Promise<GridRow>;
  fetchExport: (columns?: string[]) => Promise<string>;
  clearSelection: () => void;
  reorderRow: (move: RowMove) => Promise<void>;
  saveView: (name: string) => Promise<ViewNameProblem | null>;
  applyView: (id: string) => Promise<void>;
  renameView: (id: string, name: string) => Promise<ViewNameProblem | null>;
  deleteView: (id: string) => Promise<void>;
  saveOverView: (id: string) => Promise<void>;
}

export interface FilterGridMeta {
  def: BaseGridDef;
  source: DataSource;
  scope: QueryScope | null;
  filters: FilterDef[];
  sorts: SortDef[];
  editable: string[];
  editLimit: number;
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
