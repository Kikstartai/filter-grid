"use client";

import { useEffect, useState, type ReactNode } from "react";

import {
  createGroupStore,
  encodeQuery,
  formatAverage,
  formatSum,
  getField,
  BLANK_GROUP,
  listTotalFields,
  listFilterFields,
  listFilteredFields,
  manualOrderAction,
  type BaseFieldDef,
  type BaseGridDef,
  toProblem,
  type GroupHeader,
  type GroupNode,
  type Problem,
  resolveKeyField,
  type QueryState,
  type RowMove,
  type SortDirection,
} from "@kikstart/filter-grid";

import {
  CardList as BaseCardList,
  type CardListProps as BaseCardListProps,
} from "../components/card-list.tsx";
import { ColumnsMenu as BaseColumnsMenu } from "../components/columns-menu.tsx";
import {
  DataGrid as BaseDataGrid,
  DataGridDefaultParts,
  type DataGridProps as BaseDataGridProps,
  type GridGroup,
  type GridSelection,
} from "../components/data-grid.tsx";
import type { RowWindow } from "../components/fields.ts";
import {
  formatList,
  formatRows,
  useCurrency,
  useLocale,
  formatCell,
  useMessages,
  type FilterGridMessages,
} from "../components/messages.tsx";
import { useStoreValue } from "../components/use-store-value.ts";
import { formatGridProblem } from "../react/filter-grid-format.ts";
import {
  useColumns,
  useRowsState,
  useMatchingCount,
  useCapabilities,
  useFilterDefs,
  useExplain,
  useAvailability,
  useQueryState,
  useReorderAvailability,
} from "../react/filter-grid-hooks.ts";
import {
  useFilterGridActions,
  useFilterGridMeta,
  useFilterGridState,
} from "../react/filter-grid-context.tsx";
import { FieldFilter, isFilterOffered } from "./filters.tsx";
import { useTotalCells } from "./summaries.tsx";

function useRowWindow(): RowWindow {
  const { def } = useFilterGridMeta();
  const { loadMore } = useFilterGridActions();
  const messages = useMessages();
  const locale = useLocale();
  const state = useRowsState();
  return {
    rows: state.rows,
    hasNext: state.hasNext,
    onEndReached: loadMore,
    loading: state.status === "loading",
    error: state.error
      ? formatGridProblem(messages, def, state.error, locale)
      : null,
    pages: state.pages,
  };
}

export type DataGridProps = Pick<
  BaseDataGridProps,
  | "rowLabel"
  | "onRowOpen"
  | "rowHref"
  | "rowActions"
  | "onRowAction"
  | "rowNumbers"
  | "cells"
>;

export interface DataGridRootProps extends DataGridProps {
  children: ReactNode;
}

export function useGridSelection() {
  const { selection } = useFilterGridState();
  const state = useStoreValue(selection.subscribe, selection.get);
  useEffect(
    () => () =>
      selection.set({ ...selection.get(), ids: [], allMatching: false }),
    [selection],
  );
  return {
    onSelectionChange: (next: GridSelection) =>
      selection.set({ ...selection.get(), ...next }),
    selectionKey: state.key,
    matchingCount: useMatchingCount(),
  };
}

interface ReorderFailure {
  problem: Problem;
  query: QueryState;
}

function useGridReorder() {
  const { def } = useFilterGridMeta();
  const messages = useMessages();
  const locale = useLocale();
  const reorder = useReorderAvailability();
  const query = useQueryState();
  const { reorderRow, dispatch } = useFilterGridActions();
  const [failure, setFailure] = useState<ReorderFailure | null>(null);
  if (!reorder) {
    return {};
  }
  const problem = failure?.query === query ? failure.problem : null;
  return {
    reorder: {
      ...reorder,
      error: problem
        ? messages.reorderFailed({
            reason: formatGridProblem(messages, def, problem, locale),
          })
        : null,
    },
    onRowReorder: (move: RowMove) => {
      reorderRow(move).then(
        () => setFailure(null),
        (error: unknown) => setFailure({ problem: toProblem(error), query }),
      );
    },
    onReorderSwitch: () => {
      const action = manualOrderAction(def);
      if (action) {
        dispatch(action);
      }
    },
  };
}

type FieldMark = "sortable" | "filterable";

const markedFields = new WeakMap<BaseGridDef, Record<FieldMark, Set<string>>>();

function listMarkedKeys(def: BaseGridDef, mark: FieldMark): Set<string> {
  return new Set(
    def.fields
      .filter((field) => field[mark] === true)
      .map((field) => field.key),
  );
}

// Read once per def, not on every page of rows, so the header controls keep their identity.
function listMarkedFields(def: BaseGridDef, mark: FieldMark): Set<string> {
  const marks = markedFields.get(def) ?? {
    sortable: listMarkedKeys(def, "sortable"),
    filterable: listMarkedKeys(def, "filterable"),
  };
  markedFields.set(def, marks);
  return marks[mark];
}

function useSortReasons(sortable: Set<string>): Record<string, string> {
  const explain = useExplain();
  const availability = useAvailability();
  const { sortFields, thenByFields } = useCapabilities();
  const unavailable = [...new Set([...sortFields, ...thenByFields])].filter(
    (key) =>
      sortable.has(key) &&
      !availability.sorts.includes(key) &&
      !availability.thenBy.includes(key),
  );
  return Object.fromEntries(
    unavailable.map((key) => [
      key,
      explain({
        type: sortFields.includes(key) ? "sort" : "thenBy",
        field: key,
      }),
    ]),
  );
}

function useGridControls() {
  const { def, source } = useFilterGridMeta();
  const query = useQueryState();
  const availability = useAvailability();
  const { dispatch } = useFilterGridActions();
  const { state: columns, store } = useColumns();
  const sortable = listMarkedFields(def, "sortable");
  const filterable = listMarkedFields(def, "filterable");
  const sortReasons = useSortReasons(sortable);
  const filterDefs = useFilterDefs();
  return {
    fields: def.fields,
    keyField: resolveKeyField(def),
    columns,
    onColumnsChange: store.setColumns,
    sorts: query.sort,
    sortableFields: availability.sorts.filter((key) => sortable.has(key)),
    addableSortFields: availability.thenBy.filter((key) => sortable.has(key)),
    sortReasons,
    onSortChange: (field: string, direction: SortDirection) =>
      dispatch({ type: "setSort", field, direction }),
    onSortAdd: (field: string, direction: SortDirection) =>
      dispatch({ type: "addSort", field, direction }),
    onSortRemove: (field: string) => dispatch({ type: "removeSort", field }),
    filters: Object.fromEntries(
      listFilterFields(def, source.capabilities)
        .filter(
          (field) =>
            filterable.has(field.key) &&
            isFilterOffered(field, source.features),
        )
        .map((field) => [
          field.key,
          <FieldFilter
            key={field.key}
            field={field}
            def={filterDefs.find((item) => item.name === field.key)}
          />,
        ]),
    ),
    activeFilters: listFilteredFields(query),
  };
}

function FlatRoot({ children, ...host }: DataGridRootProps) {
  const rowWindow = useRowWindow();
  const state = useRowsState();
  const controls = useGridControls();
  const selection = useGridSelection();
  const reorder = useGridReorder();
  return (
    <BaseDataGrid.Root
      {...host}
      {...controls}
      {...rowWindow}
      {...selection}
      {...reorder}
      resetKey={state.query}
    >
      {children}
    </BaseDataGrid.Root>
  );
}

function ignoreEnd(): void {
  return;
}

function formatGroupLabel(
  messages: FilterGridMessages,
  field: BaseFieldDef | null,
  header: GroupHeader,
  locale: string,
  currency: string | undefined,
): string {
  if (field?.nullable && header.value === BLANK_GROUP) {
    return messages.blankValue;
  }
  if (header.label !== null) {
    return header.label;
  }
  return field
    ? formatCell(messages, field, header.value, locale, currency)
    : header.value;
}

function formatGroupSums(
  messages: FilterGridMessages,
  totals: BaseFieldDef[],
  group: GroupNode,
  locale: string,
  currency: string | undefined,
): string | null {
  const { sums } = group.header;
  if (!sums || totals.length === 0) {
    return null;
  }
  return formatList(
    locale,
    totals.flatMap((field) => {
      const sum = `${messages.totalSum({ label: field.label })} ${formatSum(field, sums[field.key] ?? 0, locale, currency)}`;
      const average = group.averages?.[field.key] ?? null;
      return average === null
        ? [sum]
        : [
            sum,
            `${messages.totalAverage({ label: field.label })} ${formatAverage(field, average, locale, currency)}`,
          ];
    }),
    "unit",
  );
}

interface GroupFormat {
  def: BaseGridDef;
  messages: FilterGridMessages;
  fields: (BaseFieldDef | null)[];
  totals: BaseFieldDef[];
  locale: string;
  currency: string | undefined;
}

function toGridGroup(group: GroupNode, format: GroupFormat): GridGroup {
  const { def, messages, locale, currency } = format;
  const depth = group.path.length - 1;
  return {
    key: group.key,
    depth,
    label: formatGroupLabel(
      messages,
      format.fields[depth] ?? null,
      group.header,
      locale,
      currency,
    ),
    count: formatRows(
      messages,
      group.header.count,
      locale,
      group.header.capped,
    ),
    detail: formatGroupSums(messages, format.totals, group, locale, currency),
    expanded: group.expanded,
    children: group.children?.map((child) => toGridGroup(child, format)),
    rows: group.rows,
    hasNext: group.hasNext,
    loading: group.status === "loading",
    error: group.error
      ? formatGridProblem(messages, def, group.error, locale)
      : null,
  };
}

function GroupedRoot({ children, ...host }: DataGridRootProps) {
  const { def, source } = useFilterGridMeta();
  const query = useQueryState();
  const messages = useMessages();
  const locale = useLocale();
  const currency = useCurrency();
  const controls = useGridControls();
  const { onSelectionChange, selectionKey } = useGridSelection();
  const [groupStore] = useState(() => createGroupStore(def, source, query));
  const state = useStoreValue(groupStore.subscribe, groupStore.getState);
  const format: GroupFormat = {
    def,
    messages,
    fields: query.group.map((key) => getField(def, key)),
    totals: listTotalFields(def),
    locale,
    currency,
  };
  return (
    <BaseDataGrid.Root
      {...host}
      {...controls}
      onSelectionChange={onSelectionChange}
      selectionKey={selectionKey}
      rows={[]}
      hasNext={false}
      onEndReached={ignoreEnd}
      loading={state.status === "loading"}
      pages={state.loaded ? undefined : 0}
      error={
        state.error
          ? formatGridProblem(messages, def, state.error, locale)
          : null
      }
      truncated={state.truncated}
      resetKey={groupStore}
      groups={state.groups.map((group) => toGridGroup(group, format))}
      onGroupToggle={groupStore.toggle}
      onGroupLoadMore={groupStore.loadMore}
    >
      {children}
    </BaseDataGrid.Root>
  );
}

function DataGridRoot({ children, ...host }: DataGridRootProps) {
  const { def } = useFilterGridMeta();
  const query = useQueryState();
  if (query.group.length === 0) {
    return <FlatRoot {...host}>{children}</FlatRoot>;
  }
  const key = encodeQuery(def, { ...query, cursor: null }).toString();
  return (
    <GroupedRoot key={key} {...host}>
      {children}
    </GroupedRoot>
  );
}

function DataGridTotals() {
  return <BaseDataGrid.Totals totals={useTotalCells()} />;
}

function useHasTotals(): boolean {
  const { def } = useFilterGridMeta();
  return listTotalFields(def).length > 0;
}

function DataGridBody() {
  if (!useHasTotals()) {
    return <BaseDataGrid.Body />;
  }
  return (
    <BaseDataGrid.Body>
      <DataGridTotals />
    </BaseDataGrid.Body>
  );
}

function DefaultParts() {
  if (!useHasTotals()) {
    return <DataGridDefaultParts />;
  }
  return (
    <DataGridDefaultParts>
      <DataGridTotals />
    </DataGridDefaultParts>
  );
}

function DefaultDataGrid(host: DataGridProps) {
  return (
    <DataGridRoot {...host}>
      <DefaultParts />
    </DataGridRoot>
  );
}

export const DataGrid = Object.assign(DefaultDataGrid, {
  Root: DataGridRoot,
  Toolbar: BaseDataGrid.Toolbar,
  Status: BaseDataGrid.Status,
  ColumnsMenu: BaseDataGrid.ColumnsMenu,
  Selection: BaseDataGrid.Selection,
  Body: DataGridBody,
  Totals: DataGridTotals,
});

export function ColumnsMenu() {
  const { def } = useFilterGridMeta();
  const { state, store } = useColumns();
  return (
    <BaseColumnsMenu
      fields={def.fields}
      columns={state}
      onColumnsChange={store.setColumns}
    />
  );
}

export interface CardListProps extends Pick<
  BaseCardListProps,
  | "rowLabel"
  | "onRowOpen"
  | "rowHref"
  | "rowActions"
  | "onRowAction"
  | "selectionActions"
  | "cells"
> {
  titleField: string;
  badgeField: string;
  maxColumns?: number;
}

export function CardList(props: CardListProps) {
  const { def } = useFilterGridMeta();
  const rowWindow = useRowWindow();
  const state = useRowsState();
  const selection = useGridSelection();
  return (
    <BaseCardList
      {...props}
      {...rowWindow}
      {...selection}
      fields={def.fields}
      keyField={resolveKeyField(def)}
      resetKey={state.query}
    />
  );
}
