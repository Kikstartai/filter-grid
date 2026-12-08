"use client";

import { useEffect } from "react";

import {
  explainUnavailable,
  isTargetAvailable,
  getReorderField,
  getPresetView,
  getSavedView,
  isPresetModified,
  isViewModified,
  listPresetViews,
  listFilterChips,
  listAvailability,
  lockAvailability,
  resolveReorderState,
  type Problem,
  type BaseGridDef,
  type BoardStore,
  type GroupStore,
  type Store,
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
  type AppliedView,
  type PresetViewDef,
  type SavedView,
  type ViewSnapshot,
  type TotalState,
  type BaseFieldDef,
  type GridRow,
  type OpenRowState,
  type RowPanelState,
  normalizeOpenRowKey,
  readRowKey,
} from "@kikstart/filter-grid";

import {
  layoutColumns,
  type ColumnState,
  type ColumnStore,
  type GridColumn,
} from "@kikstart/filter-grid";
import {
  formatChip,
  formatReason,
  formatRows,
  nameProblem,
  type ChipItem,
} from "@kikstart/filter-grid/messages";
import {
  useValueFormat,
  useFormat,
  useFormatProblem,
} from "../ui/messages.tsx";
import { resolveColumnFloors } from "../ui/column-floors.ts";
import { useStoreValue } from "../ui/use-store-value.ts";
import { encodeViewState } from "@kikstart/filter-grid";
import {
  useFilterGridMeta,
  useFilterGridState,
} from "./filter-grid-context.tsx";

export interface ColumnsModel {
  state: ColumnState[];
  layout: GridColumn<BaseFieldDef>[];
  store: ColumnStore;
}

export interface AppliedViewItem extends AppliedView {
  name: string;
}

export interface SavedViewsModel {
  presets: PresetViewDef[];
  views: SavedView[];
  applied: AppliedViewItem | null;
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

function useSlot<T>(slot: Store<T | null>, value: T): void {
  useEffect(() => {
    slot.set(value);
    return () => {
      if (slot.get() === value) {
        slot.set(null);
      }
    };
  }, [slot, value]);
}

// The board hands its store to the provider while mounted, so the summaries read the board's refusal and never start the table's rows.
export function useBoardSlot(board: BoardStore): void {
  useSlot(useFilterGridState().board, board);
}

export function useGroupSlot(groups: GroupStore): void {
  useSlot(useFilterGridState().groups, groups);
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
  const { columns, floors } = useFilterGridState();
  const state = useStoreValue(columns.subscribe, columns.getColumns);
  const measured = useStoreValue(floors.subscribe, floors.get);
  const layout = layoutColumns(
    def.fields,
    state,
    resolveColumnFloors(def.fields, measured),
  );
  return { state, layout, store: columns };
}

type AppliedViewState = Pick<SavedViewsModel, "applied" | "modified">;

const NONE_APPLIED: AppliedViewState = { applied: null, modified: false };

interface ViewContext {
  def: BaseGridDef;
  capabilities: DataSourceCapabilities;
  presets: PresetViewDef[];
  views: SavedView[];
  query: QueryState;
  layout: GridLayout;
  snapshot: ViewSnapshot;
}

function readAppliedPreset(context: ViewContext, id: string): AppliedViewState {
  const preset = getPresetView(context.presets, id);
  if (!preset) {
    return NONE_APPLIED;
  }
  return {
    applied: { type: "preset", id, name: preset.label },
    modified: isPresetModified(
      context.def,
      context.capabilities,
      preset,
      context.query,
      context.layout,
    ),
  };
}

function readAppliedSaved(context: ViewContext, id: string): AppliedViewState {
  const view = getSavedView(context.views, id);
  if (!view) {
    return NONE_APPLIED;
  }
  return {
    applied: { type: "saved", id, name: view.name },
    modified: isViewModified(view, context.snapshot),
  };
}

function readAppliedView(
  context: ViewContext,
  applied: AppliedView | null,
): AppliedViewState {
  if (!applied) {
    return NONE_APPLIED;
  }
  if (applied.type === "preset") {
    return readAppliedPreset(context, applied.id);
  }
  return readAppliedSaved(context, applied.id);
}

export function useSavedViews(): SavedViewsModel {
  const { def, source } = useFilterGridMeta();
  const { views, columns } = useFilterGridState();
  const state = useStoreValue(views.subscribe, views.getState);
  const columnState = useStoreValue(columns.subscribe, columns.getColumns);
  const query = useQueryState();
  const layout = useGridLayout();
  const { capabilities } = source;
  const presets = listPresetViews(def, capabilities);
  const context: ViewContext = {
    def,
    capabilities,
    presets,
    views: state.views,
    query,
    layout,
    snapshot: {
      query: encodeViewState(def, capabilities, query, layout),
      columns: columnState,
    },
  };
  return {
    presets,
    views: state.views,
    ...readAppliedView(context, state.applied),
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
      count: result,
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
  return result === null ? null : formatRows(format, result);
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

export interface SidebarState {
  open: boolean | null;
  setOpen: (open: boolean) => void;
}

export function useSidebarState(): SidebarState {
  const { sidebar } = useFilterGridState();
  const open = useStoreValue(sidebar.subscribe, sidebar.getOpen);
  return { open, setOpen: sidebar.setOpen };
}

export interface RowPanelModel {
  size: RowPanelState;
  open: OpenRowState;
  followRow: (key: string) => void;
  close: () => void;
  setWidth: (width: number) => void;
  setExpanded: (expanded: boolean) => void;
}

export function useRowPanel(): RowPanelModel {
  const { rowPanel, openRow, query } = useFilterGridState();
  const size = useStoreValue(rowPanel.subscribe, rowPanel.get);
  const open = useStoreValue(openRow.subscribe, openRow.getState);
  return {
    size,
    open,
    followRow: (key) => query.setOpenRow(key, "replace"),
    close: () => query.setOpenRow(null, "push"),
    setWidth: rowPanel.setWidth,
    setExpanded: rowPanel.setExpanded,
  };
}

// While a row panel is mounted it is where every layout opens a row; otherwise the application's own handler is.
export function useRowOpener(
  onRowOpen: ((row: GridRow) => void) | undefined,
): ((row: GridRow) => void) | undefined {
  const { rowPanel, query } = useFilterGridState();
  const { def } = useFilterGridMeta();
  const mounted = useStoreValue(
    rowPanel.subscribe,
    () => rowPanel.get().mounted > 0,
  );
  if (!mounted) {
    return onRowOpen;
  }
  return (row) => query.setOpenRow(readRowKey(def, row), "push");
}

// A row key in the URL of a grid without a panel opens nothing.
export function useShownOpenRowKey(): string | null {
  const { query, rowPanel } = useFilterGridState();
  const mounted = useStoreValue(
    rowPanel.subscribe,
    () => rowPanel.get().mounted > 0,
  );
  const open = useStoreValue(query.subscribe, query.getOpenRow);
  return mounted ? open : null;
}

export function useIsOpenRow(key: string): boolean {
  const { query, rowPanel } = useFilterGridState();
  const { def } = useFilterGridMeta();
  const wanted = normalizeOpenRowKey(def, key);
  const mounted = useStoreValue(
    rowPanel.subscribe,
    () => rowPanel.get().mounted > 0,
  );
  const open = useStoreValue(
    query.subscribe,
    () => query.getOpenRow() === wanted,
  );
  return mounted && open;
}
