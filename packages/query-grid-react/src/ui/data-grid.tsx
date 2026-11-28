"use client";

import { useEffect, useState, type ReactNode } from "react";

import {
  createGroupStore,
  encodeQuery,
  explainUnavailable,
  formatAverage,
  formatSum,
  getField,
  BLANK_GROUP,
  listTotalFields,
  listFilterFields,
  listFilteredFields,
  manualOrderAction,
  type BaseFieldDef,
  toProblem,
  type GroupHeader,
  type GroupNode,
  type Problem,
  resolveKeyField,
  type QueryState,
  type RowMove,
  type SortDirection,
} from "@kikstart/query-grid";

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
  formatProblemMessage,
  formatRows,
  useCurrency,
  useLocale,
  formatCell,
  useMessages,
  type QueryGridMessages,
} from "../components/messages.tsx";
import { useStoreValue } from "../components/use-store-value.ts";
import { formatReason } from "../react/query-grid-format.ts";
import {
  useColumns,
  useEditMode,
  useRowsState,
  useMatchingCount,
  useOfferContext,
  useOffers,
  useQueryState,
  useReorderOffer,
} from "../react/query-grid-hooks.ts";
import {
  useQueryGridActions,
  useQueryGridMeta,
  useQueryGridState,
} from "../react/query-grid-context.tsx";
import { FieldFilter } from "./filters.tsx";
import { useTotalCells } from "./summaries.tsx";

function useRowWindow(): RowWindow {
  const { loadMore } = useQueryGridActions();
  const messages = useMessages();
  const locale = useLocale();
  const state = useRowsState();
  return {
    rows: state.rows,
    hasNext: state.hasNext,
    onEndReached: loadMore,
    loading: state.status === "loading",
    error: state.error
      ? formatProblemMessage(messages, state.error, locale)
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
  | "editing"
>;

export interface DataGridRootProps extends DataGridProps {
  children: ReactNode;
}

export function useGridSelection() {
  const { selection } = useQueryGridState();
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
  const { def } = useQueryGridMeta();
  const messages = useMessages();
  const locale = useLocale();
  const offer = useReorderOffer();
  const query = useQueryState();
  const { reorderRow, dispatch } = useQueryGridActions();
  const [failure, setFailure] = useState<ReorderFailure | null>(null);
  if (!offer) {
    return {};
  }
  const problem = failure?.query === query ? failure.problem : null;
  return {
    reorder: {
      mode: offer.mode,
      reason: offer.reason,
      error: problem
        ? messages.reorderFailed({
            reason: formatProblemMessage(messages, problem, locale),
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

function useSortReasons(): Record<string, string> {
  const { def, source } = useQueryGridMeta();
  const messages = useMessages();
  const locale = useLocale();
  const query = useQueryState();
  const context = useOfferContext();
  const offers = useOffers();
  const { sortFields, thenByFields } = source.capabilities;
  const held = [...new Set([...sortFields, ...thenByFields])].filter(
    (key) => !offers.sorts.includes(key) && !offers.thenBy.includes(key),
  );
  return Object.fromEntries(
    held.map((key) => [
      key,
      formatReason(
        messages,
        def,
        explainUnavailable(
          def,
          query,
          { kind: sortFields.includes(key) ? "sort" : "thenBy", field: key },
          context,
        ),
        locale,
      ),
    ]),
  );
}

function useGridControls() {
  const { def, source } = useQueryGridMeta();
  const query = useQueryState();
  const offers = useOffers();
  const { dispatch } = useQueryGridActions();
  const { state: columns, store } = useColumns();
  const sortReasons = useSortReasons();
  return {
    fields: def.fields,
    keyField: resolveKeyField(def),
    columns,
    onColumnsChange: store.setColumns,
    sorts: query.sort,
    sortableFields: offers.sorts,
    addableSortFields: offers.thenBy,
    sortReasons,
    onSortChange: (field: string, direction: SortDirection) =>
      dispatch({ type: "setSort", field, direction }),
    onSortAdd: (field: string, direction: SortDirection) =>
      dispatch({ type: "addSort", field, direction }),
    onSortRemove: (field: string) => dispatch({ type: "removeSort", field }),
    filters: Object.fromEntries(
      listFilterFields(def, source.capabilities).map((field) => [
        field.key,
        <FieldFilter key={field.key} field={field} />,
      ]),
    ),
    activeFilters: listFilteredFields(query),
  };
}

// The seam is passed on only in Edit mode, so a grid that is being read runs none of it.
function useEditing(host: DataGridProps): DataGridProps["editing"] {
  const editing = useEditMode();
  return editing ? host.editing : null;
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
      editing={useEditing(host)}
      capped={state.capped}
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
  messages: QueryGridMessages,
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
  messages: QueryGridMessages,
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
  messages: QueryGridMessages;
  fields: (BaseFieldDef | null)[];
  totals: BaseFieldDef[];
  locale: string;
  currency: string | undefined;
}

function toGridGroup(group: GroupNode, format: GroupFormat): GridGroup {
  const { messages, locale, currency } = format;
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
      ? formatProblemMessage(messages, group.error, locale)
      : null,
  };
}

function GroupedRoot({ children, ...host }: DataGridRootProps) {
  const { def, source } = useQueryGridMeta();
  const query = useQueryState();
  const messages = useMessages();
  const locale = useLocale();
  const currency = useCurrency();
  const controls = useGridControls();
  const { onSelectionChange, selectionKey } = useGridSelection();
  const [groupStore] = useState(() => createGroupStore(def, source, query));
  const state = useStoreValue(groupStore.subscribe, groupStore.getState);
  const format: GroupFormat = {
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
      editing={null}
      onSelectionChange={onSelectionChange}
      selectionKey={selectionKey}
      rows={[]}
      hasNext={false}
      onEndReached={ignoreEnd}
      loading={state.status === "loading"}
      pages={state.loaded ? undefined : 0}
      error={
        state.error ? formatProblemMessage(messages, state.error, locale) : null
      }
      capped={state.truncated}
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
  const { def } = useQueryGridMeta();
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
  const { def } = useQueryGridMeta();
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
  const { def } = useQueryGridMeta();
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
> {
  titleField: string;
  badgeField: string;
  maxColumns?: number;
}

export function CardList(props: CardListProps) {
  const { def } = useQueryGridMeta();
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
