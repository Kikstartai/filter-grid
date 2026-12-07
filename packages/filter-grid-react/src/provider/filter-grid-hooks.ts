"use client";

import { useEffect } from "react";

import {
  explainUnavailable,
  type Problem,
  getReorderField,
  getSavedView,
  isViewModified,
  listFilterChips,
  listAvailability,
  lockAvailability,
  resolveReorderState,
  type BaseGridDef,
  type BoardStore,
  type CountState,
  type FacetState,
  type RowsState,
  type FilterChip,
  type GridFeatures,
  type GridLayout,
  type DataSourceCapabilities,
  type Availability,
  type AvailabilityTarget,
  type QueryScope,
  type QueryState,
  type ReorderMode,
  type SavedView,
  type TotalState,
  type BaseFieldDef,
} from "@kikstart/filter-grid";

import {
  layoutColumns,
  type ColumnState,
  type ColumnStore,
  type GridColumn,
} from "@kikstart/filter-grid";
import type { ChipItem } from "@kikstart/filter-grid/messages";
import {
  formatRows,
  useValueFormat,
  useFormat,
  useFormatProblem,
} from "../ui/messages.tsx";
import { useStoreValue } from "../ui/use-store-value.ts";
import {
  formatChip,
  formatReason,
  nameProblem,
} from "@kikstart/filter-grid/messages";
import { encodeUrlState } from "@kikstart/filter-grid";
import {
  useFilterGridMeta,
  useFilterGridState,
} from "./filter-grid-context.tsx";

export interface ColumnsModel {
  state: ColumnState[];
  layout: GridColumn<BaseFieldDef>[];
  store: ColumnStore;
}

export interface SavedViewsModel {
  views: SavedView[];
  applied: SavedView | null;
  modified: boolean;
}

export interface AvailabilityState {
  available: boolean;
  reason: string | null;
}

export interface LabelledChip {
  chip: FilterChip;
  item: ChipItem;
}

export function useQueryState(): QueryState {
  const { query } = useFilterGridState();
  return useStoreValue(query.subscribe, query.getQuery);
}

export function useGridLayout(): GridLayout {
  const { query } = useFilterGridState();
  return useStoreValue(query.subscribe, query.getLayout);
}

export function useEditMode(): boolean {
  const { query } = useFilterGridState();
  return useStoreValue(query.subscribe, query.getEdit);
}

export function useFormatGridProblem(): (problem: Problem) => string {
  const format = useFormat();
  const formatProblem = useFormatProblem();
  const { def } = useFilterGridMeta();
  return (problem) => formatProblem(nameProblem(format, def, problem));
}

export function useEditLock(): string | null {
  const formatGridProblem = useFormatGridProblem();
  const editing = useEditMode();
  return editing
    ? formatReason(formatGridProblem, {
        code: "edit_mode",
        field: null,
        op: null,
      })
    : null;
}

export function useCapabilities(): DataSourceCapabilities {
  return useFilterGridMeta().source.capabilities;
}

const availabilityByQuery = new WeakMap<
  QueryState,
  WeakMap<DataSourceCapabilities, Availability>
>();

function readAvailability(
  def: BaseGridDef,
  query: QueryState,
  capabilities: DataSourceCapabilities,
): Availability {
  const bySource =
    availabilityByQuery.get(query) ??
    new WeakMap<DataSourceCapabilities, Availability>();
  availabilityByQuery.set(query, bySource);
  const availability =
    bySource.get(capabilities) ?? listAvailability(def, query, capabilities);
  bySource.set(capabilities, availability);
  return availability;
}

const lockedAvailability = new WeakMap<Availability, Availability>();

function readLockedAvailability(availability: Availability): Availability {
  const locked =
    lockedAvailability.get(availability) ?? lockAvailability(availability);
  lockedAvailability.set(availability, locked);
  return locked;
}

export function useAvailability(): Availability {
  const { def } = useFilterGridMeta();
  const availability = readAvailability(
    def,
    useQueryState(),
    useCapabilities(),
  );
  return useEditMode() ? readLockedAvailability(availability) : availability;
}

export function useRowsState(): RowsState {
  const { rows } = useFilterGridState();
  return useStoreValue(rows.subscribe, rows.getState);
}

// The grid says a refused query once, beside its rows; a summary of it would claim results it does not have.
export function useRowsRefused(): boolean {
  const { refusal } = useFilterGridState();
  return useStoreValue(refusal.subscribe, refusal.get);
}

// The board hands its store to the provider while mounted, so the summaries read the board's refusal and never start the table's rows.
export function useBoardSlot(board: BoardStore): void {
  const { board: slot } = useFilterGridState();
  useEffect(() => {
    slot.set(board);
    return () => {
      if (slot.get() === board) {
        slot.set(null);
      }
    };
  }, [slot, board]);
}

export function useCountState(): CountState {
  const { count } = useFilterGridState();
  return useStoreValue(count.subscribe, count.getState);
}

export function useTotalState(): TotalState {
  const { total } = useFilterGridState();
  return useStoreValue(total.subscribe, total.getState);
}

// A panel names its field while mounted, so the facet request counts only the fields on screen.
export function useFacetState(field: string): FacetState {
  const { facet } = useFilterGridState();
  useEffect(() => facet.watch(field), [facet, field]);
  return useStoreValue(facet.subscribe, facet.getState);
}

export function useLabelState(): Record<string, string> {
  const { label } = useFilterGridState();
  return useStoreValue(label.subscribe, label.getState);
}

export function useFeatures(): GridFeatures {
  return useFilterGridMeta().source.features;
}

function isTargetAvailable(
  availability: Availability,
  target: AvailabilityTarget,
): boolean {
  switch (target.type) {
    case "search":
      return availability.search;
    case "combine":
      return availability.combineOr;
    case "filter":
      return (availability.filters[target.field] ?? []).some(
        (entry) => entry.op === target.op && entry.available,
      );
    case "group":
      return availability.groups.includes(target.field);
    case "subgroup":
      return availability.subgroups.includes(target.field);
    case "sort":
      return availability.sorts.includes(target.field);
    case "thenBy":
      return availability.thenBy.includes(target.field);
  }
}

export function useExplain(): (target: AvailabilityTarget) => string {
  const formatGridProblem = useFormatGridProblem();
  const query = useQueryState();
  const editing = useEditMode();
  return (target) =>
    formatReason(formatGridProblem, explainUnavailable(query, target, editing));
}

export function useAvailabilityState(
  target: AvailabilityTarget,
): AvailabilityState {
  const explain = useExplain();
  const available = isTargetAvailable(useAvailability(), target);
  return { available, reason: available ? null : explain(target) };
}

export function useFilterChips(): LabelledChip[] {
  const { def } = useFilterGridMeta();
  const format = useFormat();
  const view = useValueFormat();
  const query = useQueryState();
  const known = useLabelState();
  return listFilterChips(def, query, view, known).map((chip) => ({
    chip,
    item: formatChip(format, def, chip),
  }));
}

export function useColumns(): ColumnsModel {
  const { def } = useFilterGridMeta();
  const { columns } = useFilterGridState();
  const state = useStoreValue(columns.subscribe, columns.getColumns);
  return { state, layout: layoutColumns(def.fields, state), store: columns };
}

export function useSavedViews(): SavedViewsModel {
  const { def, source } = useFilterGridMeta();
  const { views, columns } = useFilterGridState();
  const state = useStoreValue(views.subscribe, views.getState);
  const columnState = useStoreValue(columns.subscribe, columns.getColumns);
  const query = useQueryState();
  const layout = useGridLayout();
  const applied = getSavedView(state.views, state.appliedId);
  const snapshot = {
    query: encodeUrlState(def, source.capabilities, {
      query,
      layout,
      edit: false,
    }),
    columns: columnState,
  };
  return {
    views: state.views,
    applied,
    modified: applied !== null && isViewModified(applied, snapshot),
  };
}

export type RowSelection =
  | { type: "none" }
  | { type: "rows"; ids: string[] }
  | {
      type: "matching";
      query: QueryState;
      scope: QueryScope | null;
      count: number | null;
      capped: boolean;
    };

function subscribeNothing(): () => void {
  return () => undefined;
}

// The count is read only while a selection needs it, so selecting adds no request the page was not already making.
function useSelectionCount(wanted: boolean): CountState {
  const { count } = useFilterGridState();
  return useStoreValue(
    wanted ? count.subscribe : subscribeNothing,
    count.getState,
  );
}

export function useRowSelection(): RowSelection {
  const { scope } = useFilterGridMeta();
  const { selection } = useFilterGridState();
  const state = useStoreValue(selection.subscribe, selection.get);
  const query = useQueryState();
  const { result } = useSelectionCount(state.allMatching);
  if (state.allMatching) {
    return {
      type: "matching",
      query,
      scope,
      count: result?.count ?? null,
      capped: result?.capped ?? false,
    };
  }
  return state.ids.length > 0
    ? { type: "rows", ids: state.ids }
    : { type: "none" };
}

export function useMatchingCount(): string | null {
  const format = useFormat();
  const { selection } = useFilterGridState();
  const state = useStoreValue(selection.subscribe, selection.get);
  const { result } = useSelectionCount(state.ids.length > 0);
  return result ? formatRows(format, result.count, result.capped) : null;
}

export interface ReorderAvailability {
  mode: ReorderMode;
  reason: string | null;
}

export function useReorderAvailability(): ReorderAvailability | null {
  const { def, source } = useFilterGridMeta();
  const formatGridProblem = useFormatGridProblem();
  const query = useQueryState();
  const context = useCapabilities();
  const availability = readAvailability(def, query, context);
  const locked = useEditLock();
  const field = getReorderField(def)?.key ?? "";
  const state = resolveReorderState(
    def,
    query,
    availability.sorts.includes(field),
  );
  if (!state) {
    return null;
  }
  if (locked !== null) {
    return { mode: "unavailable", reason: locked };
  }
  if (!state.problem) {
    return { mode: state.mode, reason: null };
  }
  const sortable =
    state.problem.code === "reorder_unsortable" &&
    source.capabilities.sortFields.includes(field);
  if (sortable) {
    const target = { type: "sort" as const, field };
    const reason = explainUnavailable(query, target);
    return {
      mode: state.mode,
      reason: formatReason(formatGridProblem, reason),
    };
  }
  return {
    mode: state.mode,
    reason: formatGridProblem(state.problem),
  };
}
