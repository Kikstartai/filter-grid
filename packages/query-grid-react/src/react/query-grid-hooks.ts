"use client";

import {
  explainUnavailable,
  getReorderField,
  getSavedView,
  isViewModified,
  listFilterChips,
  listOffers,
  resolveReorderState,
  type BaseGridDef,
  type CountState,
  type FacetState,
  type RowsState,
  type FilterChip,
  type SourceLimits,
  type GridView,
  type OfferContext,
  type Offers,
  type OfferTarget,
  type QueryScope,
  type QueryState,
  type ReorderMode,
  type SavedView,
  type TotalState,
} from "@kikstart/query-grid";

import {
  layoutColumns,
  type ColumnState,
  type ColumnStore,
  type GridColumn,
} from "../components/column-state.ts";
import type { FieldDef } from "../components/fields.ts";
import type { ChipItem } from "../components/filter-bar.tsx";
import {
  formatRows,
  useCurrency,
  useLocale,
  useMessages,
} from "../components/messages.tsx";
import { useStoreValue } from "../components/use-store-value.ts";
import { formatChip, formatReason } from "./query-grid-format.ts";
import { encodeUrlState } from "./url-state.ts";
import { useQueryGridMeta, useQueryGridState } from "./query-grid-context.tsx";

export interface ColumnsModel {
  state: ColumnState[];
  layout: GridColumn<FieldDef>[];
  store: ColumnStore;
}

export interface SavedViewsModel {
  views: SavedView[];
  applied: SavedView | null;
  modified: boolean;
}

export interface OfferState {
  offered: boolean;
  reason: string | null;
}

export interface LabelledChip {
  chip: FilterChip;
  item: ChipItem;
}

export function useQueryState(): QueryState {
  const { query } = useQueryGridState();
  return useStoreValue(query.subscribe, query.getQuery);
}

export function useGridView(): GridView {
  const { query } = useQueryGridState();
  return useStoreValue(query.subscribe, query.getView);
}

export function useEditMode(): boolean {
  const { query } = useQueryGridState();
  return useStoreValue(query.subscribe, query.getEdit);
}

export function useOfferContext(): OfferContext {
  const { offer } = useQueryGridState();
  return useStoreValue(offer.subscribe, offer.getState);
}

const offersByQuery = new WeakMap<QueryState, WeakMap<OfferContext, Offers>>();

function readOffers(
  def: BaseGridDef,
  query: QueryState,
  context: OfferContext,
): Offers {
  const byContext =
    offersByQuery.get(query) ?? new WeakMap<OfferContext, Offers>();
  offersByQuery.set(query, byContext);
  const offers = byContext.get(context) ?? listOffers(def, query, context);
  byContext.set(context, offers);
  return offers;
}

export function useOffers(): Offers {
  const { def } = useQueryGridMeta();
  return readOffers(def, useQueryState(), useOfferContext());
}

export function useRowsState(): RowsState {
  const { rows } = useQueryGridState();
  return useStoreValue(rows.subscribe, rows.getState);
}

export function useCountState(): CountState {
  const { count } = useQueryGridState();
  return useStoreValue(count.subscribe, count.getState);
}

export function useTotalState(): TotalState {
  const { total } = useQueryGridState();
  return useStoreValue(total.subscribe, total.getState);
}

export function useFacetState(): FacetState {
  const { facet } = useQueryGridState();
  return useStoreValue(facet.subscribe, facet.getState);
}

export function useLabelState(): Record<string, string> {
  const { label } = useQueryGridState();
  return useStoreValue(label.subscribe, label.getState);
}

export function useLimitsState(): SourceLimits | null {
  const { limits } = useQueryGridState();
  return useStoreValue(limits.subscribe, limits.getState);
}

function isOffered(offers: Offers, target: OfferTarget): boolean {
  switch (target.kind) {
    case "search":
      return offers.search;
    case "combine":
      return offers.combineOr;
    case "filter":
      return (offers.filters[target.field] ?? []).some(
        (offer) => offer.op === target.op && offer.offered,
      );
    case "group":
      return offers.groups.includes(target.field);
    case "subgroup":
      return offers.subgroups.includes(target.field);
    case "sort":
      return offers.sorts.includes(target.field);
    case "thenBy":
      return offers.thenBy.includes(target.field);
  }
}

export function useOfferState(target: OfferTarget): OfferState {
  const { def } = useQueryGridMeta();
  const messages = useMessages();
  const locale = useLocale();
  const query = useQueryState();
  const context = useOfferContext();
  const offered = isOffered(useOffers(), target);
  return {
    offered,
    reason: offered
      ? null
      : formatReason(
          messages,
          def,
          explainUnavailable(def, query, target, context),
          locale,
        ),
  };
}

export function useFilterChips(): LabelledChip[] {
  const { def } = useQueryGridMeta();
  const messages = useMessages();
  const locale = useLocale();
  const currency = useCurrency();
  const query = useQueryState();
  const known = useLabelState();
  return listFilterChips(def, query, known, locale, currency).map((chip) => ({
    chip,
    item: formatChip(messages, def, chip),
  }));
}

export function useColumns(): ColumnsModel {
  const { def } = useQueryGridMeta();
  const { columns } = useQueryGridState();
  const state = useStoreValue(columns.subscribe, columns.getColumns);
  return { state, layout: layoutColumns(def.fields, state), store: columns };
}

export function useSavedViews(): SavedViewsModel {
  const { def, source } = useQueryGridMeta();
  const { views, columns } = useQueryGridState();
  const state = useStoreValue(views.subscribe, views.getState);
  const columnState = useStoreValue(columns.subscribe, columns.getColumns);
  const query = useQueryState();
  const view = useGridView();
  const applied = getSavedView(state.views, state.appliedId);
  const snapshot = {
    query: encodeUrlState(def, source.capabilities, { query, view }),
    columns: columnState,
  };
  return {
    views: state.views,
    applied,
    modified: applied !== null && isViewModified(applied, snapshot),
  };
}

export type RowSelection =
  | { kind: "none" }
  | { kind: "rows"; ids: string[] }
  | {
      kind: "matching";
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
  const { count } = useQueryGridState();
  return useStoreValue(
    wanted ? count.subscribe : subscribeNothing,
    count.getState,
  );
}

export function useRowSelection(): RowSelection {
  const { scope } = useQueryGridMeta();
  const { selection } = useQueryGridState();
  const state = useStoreValue(selection.subscribe, selection.get);
  const query = useQueryState();
  const { result } = useSelectionCount(state.allMatching);
  if (state.allMatching) {
    return {
      kind: "matching",
      query,
      scope,
      count: result?.count ?? null,
      capped: result?.capped ?? false,
    };
  }
  return state.ids.length > 0
    ? { kind: "rows", ids: state.ids }
    : { kind: "none" };
}

export function useMatchingCount(): string | null {
  const messages = useMessages();
  const locale = useLocale();
  const { selection } = useQueryGridState();
  const state = useStoreValue(selection.subscribe, selection.get);
  const { result } = useSelectionCount(state.ids.length > 0);
  return result
    ? formatRows(messages, result.count, locale, result.capped)
    : null;
}

export interface ReorderOffer {
  mode: ReorderMode;
  reason: string | null;
}

export function useReorderOffer(): ReorderOffer | null {
  const { def, source } = useQueryGridMeta();
  const messages = useMessages();
  const locale = useLocale();
  const query = useQueryState();
  const context = useOfferContext();
  const offers = useOffers();
  const editing = useEditMode();
  const field = getReorderField(def)?.key ?? "";
  const state = resolveReorderState(def, query, offers.sorts.includes(field));
  if (!state) {
    return null;
  }
  if (editing) {
    return { mode: "held", reason: messages.editHolds };
  }
  if (!state.problem) {
    return { mode: state.mode, reason: null };
  }
  const sortable =
    state.problem.code === "reorder_unsortable" &&
    source.capabilities.sortFields.includes(field);
  if (sortable) {
    const target = { kind: "sort" as const, field };
    const reason = explainUnavailable(def, query, target, context);
    return {
      mode: state.mode,
      reason: formatReason(messages, def, reason, locale),
    };
  }
  const code = state.problem.code as keyof typeof messages.reorderReasons;
  return { mode: state.mode, reason: messages.reorderReasons[code]() };
}
