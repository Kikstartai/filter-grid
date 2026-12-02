"use client";

import { createContext, use } from "react";

import type {
  BoardStore,
  BoardMove,
  CountStore,
  DataSource,
  FacetStore,
  RowStore,
  FieldOption,
  GridRow,
  GridView,
  LabelStore,
  LimitsStore,
  AvailabilityStore,
  QueryAction,
  QueryScope,
  QueryStore,
  RowMove,
  Store,
  TotalStore,
  ViewNameProblem,
} from "@kikstart/query-grid";

import type { ColumnStore } from "../components/column-state.ts";
import type { SavedViewStore } from "../components/saved-view-store.ts";
import type { GridDef } from "../components/fields.ts";

export interface SelectionState {
  ids: string[];
  allMatching: boolean;
  key: number;
}

export interface QueryGridState {
  query: QueryStore;
  rows: RowStore;
  count: CountStore;
  total: TotalStore;
  facet: FacetStore;
  label: LabelStore;
  limits: LimitsStore;
  availability: AvailabilityStore;
  columns: ColumnStore;
  views: SavedViewStore;
  selection: Store<SelectionState>;
}

export interface QueryGridActions {
  dispatch: (action: QueryAction) => void;
  loadMore: () => void;
  requestExact: () => void;
  setView: (view: GridView) => void;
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

export interface QueryGridMeta {
  def: GridDef;
  source: DataSource;
  scope: QueryScope | null;
}

export interface QueryGridContextValue {
  state: QueryGridState;
  actions: QueryGridActions;
  meta: QueryGridMeta;
}

export const QueryGridContext = createContext<QueryGridContextValue | null>(
  null,
);

function useQueryGrid(): QueryGridContextValue {
  const value = use(QueryGridContext);
  if (!value) {
    throw new Error("useQueryGrid needs a QueryGridProvider above it");
  }
  return value;
}

export function useQueryGridState(): QueryGridState {
  return useQueryGrid().state;
}

export function useQueryGridActions(): QueryGridActions {
  return useQueryGrid().actions;
}

export function useQueryGridMeta(): QueryGridMeta {
  return useQueryGrid().meta;
}
