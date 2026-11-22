"use client";

import type { ReorderMessage } from "@ui-sdk/core";
import { Button } from "@ui-sdk/react/button";
import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import {
  createMenuController,
  Menu,
  MenuContent,
  MenuTrigger,
  type MenuController,
} from "@ui-sdk/react/menu";
import {
  usePart,
  usePrimitive,
  type PrimitiveHandle,
} from "@ui-sdk/react/primitive";
import {
  createContext,
  use,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";

import {
  formatCount,
  formatValue,
  readRowKey,
  resolveRowMove,
  type GridRow,
  type ReorderMode,
  type RowMove,
  type SortDirection,
  type SortState,
} from "@kikstart/query-grid";

import { FieldCell, isSafeHref } from "./cells.tsx";
import {
  clampWidth,
  layoutColumns,
  patchColumn,
  reorderColumns,
  type ColumnPersistence,
  type ColumnState,
  type ColumnUpdate,
  type GridColumn,
} from "./column-state.ts";
import { CellTooltipContent, createCellTooltip } from "./cell-tooltip.tsx";
import { ColumnsMenu } from "./columns-menu.tsx";
import type { TotalCell } from "./count-display.tsx";
import { FeedNotice, isWindowBlank, LoadedText } from "./feed-notice.tsx";
import type { FieldDef, RowWindow } from "./fields.ts";
import {
  GridHeader,
  SELECT_COLUMN_WIDTH,
  type HeaderControls,
} from "./grid-header.tsx";
import {
  HEADER_HEIGHT,
  sheet,
  type RowView,
  type SheetLayout,
} from "./grid-primitive.ts";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  GripIcon,
  MoreIcon,
} from "./icons.tsx";
import {
  countParams,
  useCurrency,
  useLocale,
  useMessages,
} from "./messages.tsx";
import { GridTotals, TOTAL_ROW_HEIGHT } from "./grid-totals.tsx";
import { FILL_COLUMN_STYLE, withData } from "./part-props.ts";
import { rowRail, type RailView } from "./row-rail.ts";
import { useColumnState } from "./use-column-state.ts";
import { useVirtualItems } from "./use-virtual-items.ts";

type SheetHandle = PrimitiveHandle<typeof sheet>;
type RailHandle = PrimitiveHandle<typeof rowRail>;
type Column = GridColumn<FieldDef>;

const REORDER_COLUMN_WIDTH = 32;
const ROW_NUMBER_COLUMN_WIDTH = 48;
const SWITCH_FOCUS_FRAMES = 30;
const SWITCH_PAGE_LIMIT = 10;
const ACTIONS_COLUMN_WIDTH = 44;

export interface GridGroup {
  key: string;
  label: string;
  count: string;
  detail?: string | null;
  expanded: boolean;
  rows: GridRow[];
  hasNext: boolean;
  loading: boolean;
  error?: string | null;
}

export interface GridSelection {
  ids: string[];
  allMatching: boolean;
}

export interface GridReorder {
  mode: ReorderMode;
  reason?: string | null;
  error?: string | null;
}

export interface DataGridProps extends RowWindow {
  fields: FieldDef[];
  groups?: GridGroup[];
  onGroupToggle?: (key: string) => void;
  onGroupLoadMore?: (key: string) => void;
  capped?: boolean;
  resetKey?: unknown;
  columns?: ColumnState[];
  onColumnsChange?: (columns: ColumnState[]) => void;
  columnPersistence?: ColumnPersistence;
  sort?: SortState | null;
  sorts?: SortState[];
  sortableFields?: string[];
  addableSortFields?: string[];
  sortReasons?: Record<string, string>;
  onSortChange?: (field: string, direction: SortDirection) => void;
  onSortAdd?: (field: string, direction: SortDirection) => void;
  onSortRemove?: (field: string) => void;
  filters?: Record<string, ReactNode>;
  activeFilters?: string[];
  onSelectionChange?: (selection: GridSelection) => void;
  selectionKey?: unknown;
  matchingCount?: string | null;
  rowLabel?: (row: GridRow) => string;
  onRowOpen?: (row: GridRow) => void;
  rowHref?: (row: GridRow) => string | null;
  rowActions?: (row: GridRow) => ReactNode;
  onRowAction?: (value: string, row: GridRow) => unknown;
  reorder?: GridReorder;
  onRowReorder?: (move: RowMove) => void;
  onReorderSwitch?: (row: GridRow) => void;
  rowNumbers?: boolean;
  keyField?: string;
}

export interface DataGridRootProps extends DataGridProps {
  children: ReactNode;
}

export interface DataGridToolbarProps {
  children: ReactNode;
}

export interface DataGridSelectionProps {
  children?: ReactNode;
}

export interface DataGridBodyProps {
  children?: ReactNode;
}

export interface DataGridTotalsProps {
  totals: TotalCell[];
}

interface GridLayout {
  columns: Column[];
  totalWidth: number;
  pinnedWidth: number;
  lead: number;
  colspan: number;
  openColumn: number;
  layoutKey: string;
}

type GridEntry =
  | { kind: "row"; key: string; row: number }
  | { kind: "group"; key: string; group: GridGroup }
  | { kind: "more"; key: string; group: GridGroup };

interface GroupedRows {
  rows: GridRow[];
  entries: GridEntry[];
  layout: SheetLayout;
}

function needsMoreRow(group: GridGroup): boolean {
  return group.hasNext || group.loading || Boolean(group.error);
}

function layoutGroups(
  groups: GridGroup[],
  keyOf: (row: GridRow) => string,
): GroupedRows {
  const rows: GridRow[] = [];
  const entries: GridEntry[] = [];
  const rowItems: number[] = [];
  for (const group of groups) {
    entries.push({ kind: "group", key: `group:${group.key}`, group });
    if (!group.expanded) {
      continue;
    }
    for (const row of group.rows) {
      rowItems.push(entries.length);
      entries.push({ kind: "row", key: keyOf(row), row: rows.length });
      rows.push(row);
    }
    if (needsMoreRow(group)) {
      entries.push({ kind: "more", key: `more:${group.key}`, group });
    }
  }
  return {
    rows,
    entries,
    layout: { keys: entries.map((entry) => entry.key), rowItems },
  };
}

interface SelectionControls {
  allMatching: boolean;
  selectMatching: () => void;
}

interface DataGridContextValue {
  props: DataGridProps;
  rows: GridRow[];
  entries: GridEntry[] | null;
  handle: SheetHandle;
  rail: RailHandle | null;
  menu: MenuController<GridRow>;
  selection: SelectionControls;
  labelOf: (row: GridRow) => string;
  keyOf: (row: GridRow) => string;
  switchOrder: (row: GridRow) => void;
  state: ColumnState[];
  update: (change: ColumnUpdate) => void;
  layout: GridLayout;
  setScroller: (element: HTMLDivElement | null) => void;
}

const DataGridContext = createContext<DataGridContextValue | null>(null);

function useDataGrid(): DataGridContextValue {
  const value = use(DataGridContext);
  if (!value) {
    throw new Error("A DataGrid part needs a DataGrid.Root above it");
  }
  return value;
}

function sumWidths(columns: Column[]): number {
  return columns.reduce((sum, column) => sum + column.width, 0);
}

const LEAD_CELL_STYLE = {
  position: "sticky" as const,
  zIndex: 1,
  display: "flex",
  flexShrink: 0,
  boxSizing: "border-box" as const,
};

interface RowCellProps {
  row: GridRow;
}

interface SelectCellProps extends RowCellProps {
  view: RowView;
}

function SelectCell({ row, view }: SelectCellProps) {
  const { handle, keyOf } = useDataGrid();
  const messages = useMessages();
  return (
    <div
      className="qg-cell qg-select-cell"
      style={{
        ...LEAD_CELL_STYLE,
        insetInlineStart: 0,
        width: SELECT_COLUMN_WIDTH,
      }}
    >
      <span
        className="qg-row-check"
        role="checkbox"
        aria-label={messages.selectRow}
        aria-checked={view.selected}
        data-select-row={keyOf(row)}
        data-checked={view.selected ? "" : undefined}
        tabIndex={0}
        onClick={(event) => handle.api.pressRow(keyOf(row), event.nativeEvent)}
        onKeyDown={(event) => {
          if (event.key === " " || event.key === "Enter") {
            event.preventDefault();
            event.stopPropagation();
            handle.api.pressRow(keyOf(row), event.nativeEvent);
          }
        }}
      >
        <CheckIcon size={12} />
      </span>
    </div>
  );
}

interface ReachableProps extends RowCellProps {
  reachable: boolean;
}

interface ReorderHandleProps extends ReachableProps {
  rail: RailHandle;
}

function ReorderHandle({ rail, row, reachable }: ReorderHandleProps) {
  const { props, labelOf, keyOf, switchOrder } = useDataGrid();
  const messages = useMessages();
  const mode = props.reorder?.mode ?? "ready";
  const switches = mode === "switch";
  return usePart(
    rail,
    "handle",
    { value: keyOf(row) },
    withData(
      {
        type: "button" as const,
        className: "qg-reorder-handle",
        "aria-label": switches
          ? messages.reorderSwitch
          : messages.reorderRow({ label: labelOf(row) }),
        "aria-disabled": mode === "held" ? true : undefined,
        tabIndex: reachable ? 0 : -1,
        title: switches
          ? messages.reorderSwitch
          : (props.reorder?.reason ?? undefined),
        style: { touchAction: "none" as const },
        onClick: switches ? () => switchOrder(row) : undefined,
        children: <GripIcon />,
      },
      { "data-reorder-handle": keyOf(row), "data-reorder-mode": mode },
    ),
    "button",
  );
}

function ReorderCell({ row, reachable }: ReachableProps) {
  const { rail } = useDataGrid();
  if (!rail) {
    return null;
  }
  return (
    <div
      className="qg-cell qg-reorder-cell"
      role="gridcell"
      style={{
        ...LEAD_CELL_STYLE,
        insetInlineStart: SELECT_COLUMN_WIDTH,
        width: REORDER_COLUMN_WIDTH,
      }}
    >
      <ReorderHandle rail={rail} row={row} reachable={reachable} />
    </div>
  );
}

interface RowNumberCellProps {
  index: number;
}

function RowNumberCell({ index }: RowNumberCellProps) {
  const { props, layout } = useDataGrid();
  const locale = useLocale();
  if (!props.rowNumbers) {
    return null;
  }
  return (
    <div
      className="qg-cell qg-row-number-cell"
      role="gridcell"
      data-row-number={index + 1}
      style={{
        ...LEAD_CELL_STYLE,
        insetInlineStart: layout.lead - ROW_NUMBER_COLUMN_WIDTH,
        width: ROW_NUMBER_COLUMN_WIDTH,
      }}
    >
      <bdi>{formatCount(index + 1, locale)}</bdi>
    </div>
  );
}

function isPlainClick(event: ReactMouseEvent): boolean {
  return (
    event.button === 0 &&
    !event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey
  );
}

interface OpenTargetProps extends RowCellProps {
  children: ReactNode;
}

function OpenTarget({ row, children }: OpenTargetProps) {
  const { props, keyOf } = useDataGrid();
  const { onRowOpen } = props;
  const href = props.rowHref?.(row);
  if (isSafeHref(href)) {
    return (
      <a
        className="qg-row-open"
        href={href}
        tabIndex={-1}
        data-row-open={keyOf(row)}
        onClick={(event) => {
          if (onRowOpen && isPlainClick(event)) {
            event.preventDefault();
            onRowOpen(row);
          }
        }}
      >
        {children}
      </a>
    );
  }
  if (!onRowOpen) {
    return children;
  }
  return (
    <Button
      className="qg-row-open"
      tabIndex={-1}
      data-row-open={keyOf(row)}
      onClick={() => onRowOpen(row)}
    >
      {children}
    </Button>
  );
}

function ActionsCell({ row, reachable }: ReachableProps) {
  const { props, menu, labelOf, keyOf } = useDataGrid();
  const messages = useMessages();
  if (!props.rowActions) {
    return null;
  }
  return (
    <div
      className="qg-cell qg-actions-cell"
      role="gridcell"
      style={{
        ...LEAD_CELL_STYLE,
        insetInlineEnd: 0,
        width: ACTIONS_COLUMN_WIDTH,
      }}
    >
      <MenuTrigger
        controller={menu}
        payload={row}
        className="qg-row-actions"
        aria-label={messages.rowActions({ label: labelOf(row) })}
        data-row-actions={keyOf(row)}
        tabIndex={reachable ? 0 : -1}
      >
        <MoreIcon />
      </MenuTrigger>
    </div>
  );
}

function RowActionsMenu() {
  const { props, menu } = useDataGrid();
  const { rowActions, onRowAction } = props;
  if (!rowActions) {
    return null;
  }
  return (
    <Menu
      controller={menu}
      onAction={(value: string) => {
        const row = menu.getPayload();
        return row ? onRowAction?.(value, row) : undefined;
      }}
    >
      <MenuContent<GridRow> align="end" data-part="row-actions-menu">
        {(state) => (state.payload ? rowActions(state.payload) : null)}
      </MenuContent>
    </Menu>
  );
}

interface CellContentProps extends RowCellProps {
  column: Column;
  opens: boolean;
}

function CellContent({ column, row, opens }: CellContentProps) {
  const value = row[column.field.key] ?? null;
  if (!opens) {
    return <FieldCell field={column.field} value={value} row={row} />;
  }
  return (
    <OpenTarget row={row}>
      <FieldCell field={column.field} value={value} row={row} />
    </OpenTarget>
  );
}

interface GridCellsProps {
  view: RowView;
  row: GridRow;
  index: number;
  columns: Column[];
}

function GridCells({ view, row, index, columns }: GridCellsProps) {
  const { layout } = useDataGrid();
  const reachable = view.cells.some((cell) => cell.tabIndex === 0);
  return (
    <>
      <SelectCell row={row} view={view} />
      <ReorderCell row={row} reachable={reachable} />
      <RowNumberCell index={index} />
      {columns.map((column, col) => {
        const cell = view.cells[col];
        return (
          <div
            key={column.field.key}
            className="qg-cell"
            role="gridcell"
            data-col={col}
            data-field={column.field.key}
            data-type={column.field.type}
            data-wrap={column.field.wrap ? "" : undefined}
            data-active={cell?.active ? "" : undefined}
            data-selected={cell?.selected ? "" : undefined}
            data-pinned={column.pinned ? "" : undefined}
            aria-selected={cell?.selected ?? false}
            tabIndex={cell?.tabIndex ?? -1}
            style={{
              flexShrink: 0,
              boxSizing: "border-box",
              width: column.width,
              position: column.pinned ? "sticky" : undefined,
              zIndex: column.pinned ? 1 : undefined,
              insetInlineStart: column.pinned
                ? layout.lead + column.start
                : undefined,
            }}
          >
            <CellContent
              column={column}
              row={row}
              opens={col === layout.openColumn}
            />
          </div>
        );
      })}
      <ActionsCell row={row} reachable={reachable} />
    </>
  );
}

interface GridRowPartProps {
  handle: SheetHandle;
  item: number;
  index: number;
  start: number;
  row: GridRow;
  layout: GridLayout;
}

function GridRowPart({
  handle,
  item,
  index,
  start,
  row,
  layout,
}: GridRowPartProps) {
  const { keyOf, props, menu } = useDataGrid();
  const openMenu = (event: ReactMouseEvent) => {
    if (!props.rowActions) {
      return;
    }
    event.preventDefault();
    void menu.open({
      payload: row,
      anchor: { x: event.clientX, y: event.clientY },
    });
  };
  return usePart(
    handle,
    "row",
    { row: index, id: String(index) },
    withData(
      {
        ref: (el: HTMLDivElement | null) =>
          handle.api.virtual.measure(item, el),
        className: "qg-row",
        style: rowStyle(start, layout),
        onContextMenu: openMenu,
        children: (view: RowView) => (
          <GridCells
            view={view}
            row={row}
            index={index}
            columns={layout.columns}
          />
        ),
      },
      { "data-row": index, "data-row-id": keyOf(row) },
    ),
    "div",
  );
}

interface GroupRowProps {
  handle: SheetHandle;
  item: number;
  start: number;
  group: GridGroup;
  layout: GridLayout;
}

function rowStyle(start: number, layout: GridLayout) {
  return {
    position: "absolute" as const,
    top: 0,
    insetInlineStart: 0,
    display: "flex",
    transform: `translateY(${start}px)`,
    width: layout.totalWidth,
  };
}

const GROUP_CELL_STYLE = {
  position: "sticky" as const,
  insetInlineStart: 0,
  display: "flex",
  alignItems: "center",
};

function GroupChevron({ expanded }: { expanded: boolean }) {
  if (expanded) {
    return <ChevronDownIcon />;
  }
  return (
    <span className="qg-group-chevron">
      <ChevronRightIcon />
    </span>
  );
}

function GroupDetail({ detail }: { detail?: string | null }) {
  if (!detail) {
    return null;
  }
  return <bdi className="qg-group-detail">{detail}</bdi>;
}

function GroupHeaderRow({ handle, item, start, group, layout }: GroupRowProps) {
  const { props } = useDataGrid();
  const messages = useMessages();
  return (
    <div
      ref={(el) => handle.api.virtual.measure(item, el)}
      className="qg-group-row"
      role="row"
      data-group={group.key}
      data-expanded={group.expanded ? "" : undefined}
      style={rowStyle(start, layout)}
    >
      <div
        className="qg-group-cell"
        role="gridcell"
        aria-colspan={layout.colspan}
        style={GROUP_CELL_STYLE}
      >
        <Button
          className="qg-group-toggle"
          aria-expanded={group.expanded}
          aria-label={messages.groupToggle({ label: group.label })}
          data-group-toggle={group.key}
          onClick={() => props.onGroupToggle?.(group.key)}
        >
          <GroupChevron expanded={group.expanded} />
          <bdi className="qg-group-label">{group.label}</bdi>
        </Button>
        <bdi className="qg-group-count" data-group-count={group.key}>
          {group.count}
        </bdi>
        <GroupDetail detail={group.detail} />
      </div>
    </div>
  );
}

function GroupMoreContent({ group }: { group: GridGroup }) {
  const { props } = useDataGrid();
  const messages = useMessages();
  if (group.error) {
    return (
      <bdi className="qg-notice-error" data-group-error={group.key}>
        {group.error}
      </bdi>
    );
  }
  if (group.loading) {
    return <bdi data-group-loading={group.key}>{messages.feedLoading}</bdi>;
  }
  return (
    <Button
      data-group-more={group.key}
      onClick={() => props.onGroupLoadMore?.(group.key)}
    >
      {messages.groupLoadMore}
    </Button>
  );
}

function GroupMoreRow({ handle, item, start, group, layout }: GroupRowProps) {
  return (
    <div
      ref={(el) => handle.api.virtual.measure(item, el)}
      className="qg-group-more"
      role="row"
      style={rowStyle(start, layout)}
    >
      <div
        className="qg-group-cell"
        role="gridcell"
        aria-colspan={layout.colspan}
        style={GROUP_CELL_STYLE}
      >
        <GroupMoreContent group={group} />
      </div>
    </div>
  );
}

interface GridEntryRowProps {
  entry: GridEntry;
  item: number;
  start: number;
}

function GridEntryRow({ entry, item, start }: GridEntryRowProps) {
  const { rows, handle, layout } = useDataGrid();
  if (entry.kind === "group") {
    return (
      <GroupHeaderRow
        handle={handle}
        item={item}
        start={start}
        group={entry.group}
        layout={layout}
      />
    );
  }
  if (entry.kind === "more") {
    return (
      <GroupMoreRow
        handle={handle}
        item={item}
        start={start}
        group={entry.group}
        layout={layout}
      />
    );
  }
  const row = rows[entry.row];
  if (!row) {
    return null;
  }
  return (
    <GridRowPart
      handle={handle}
      item={item}
      index={entry.row}
      start={start}
      row={row}
      layout={layout}
    />
  );
}

interface RowsFrameProps {
  mounted: number;
  size: number;
  grouped?: boolean;
  children: ReactNode;
}

function RowsFrame({ mounted, size, grouped, children }: RowsFrameProps) {
  const { layout, rail } = useDataGrid();
  return (
    <div
      className="qg-rows"
      role="rowgroup"
      data-part="grid-rows"
      data-grouped={grouped ? "" : undefined}
      data-reorder={rail ? "" : undefined}
      data-mounted={mounted}
      style={{
        position: "relative",
        flexShrink: 0,
        height: size,
        width: layout.totalWidth,
      }}
    >
      {children}
    </div>
  );
}

function GroupedRows() {
  const { entries, handle, layout } = useDataGrid();
  const { items, size } = useVirtualItems(handle.api.virtual);
  return (
    <RowsFrame mounted={items.length} size={size} grouped>
      {items.flatMap((item) => {
        const entry = entries?.[item.index];
        return entry
          ? [
              <GridEntryRow
                key={`${item.key}:${layout.layoutKey}`}
                entry={entry}
                item={item.index}
                start={item.start}
              />,
            ]
          : [];
      })}
    </RowsFrame>
  );
}

function GridRows() {
  const { rows, handle, layout } = useDataGrid();
  const { items, size } = useVirtualItems(handle.api.virtual);
  return (
    <RowsFrame mounted={items.length} size={size}>
      {items.flatMap((item) => {
        const row = rows[item.index];
        return row
          ? [
              <GridRowPart
                key={`${item.key}:${layout.layoutKey}`}
                handle={handle}
                item={item.index}
                index={item.index}
                start={item.start}
                row={row}
                layout={layout}
              />,
            ]
          : [];
      })}
    </RowsFrame>
  );
}

function GridBody() {
  const { props, entries } = useDataGrid();
  if (entries && (props.error || entries.length === 0)) {
    return <FeedNotice {...props} />;
  }
  if (entries) {
    return <GroupedRows />;
  }
  if (isWindowBlank(props)) {
    return <FeedNotice {...props} />;
  }
  return <GridRows />;
}

interface SheetStatus {
  active: string;
  range: string;
  selectedCount: number;
  copied: string;
}

function FeedProgress() {
  const { props, entries } = useDataGrid();
  const messages = useMessages();
  if (props.loading) {
    return <bdi data-status="feed">{messages.feedLoading}</bdi>;
  }
  if (props.capped) {
    return <bdi data-status="feed">{messages.feedCapped}</bdi>;
  }
  if (!props.hasNext && !entries) {
    return <bdi data-status="feed">{messages.feedEnd}</bdi>;
  }
  return <span data-status="feed" />;
}

function ReorderError() {
  const { props } = useDataGrid();
  const error = props.reorder?.error;
  if (!error) {
    return null;
  }
  return (
    <bdi className="qg-notice-error" role="alert" data-reorder-error>
      {error}
    </bdi>
  );
}

function SelectAll() {
  const { rows, handle } = useDataGrid();
  const messages = useMessages();
  const loaded = rows.length;
  return usePart(
    handle,
    "status",
    { id: "select-all" },
    {
      children: (status: SheetStatus) => (
        <Checkbox
          aria-label={messages.selectAll}
          data-select-all
          checked={loaded > 0 && status.selectedCount === loaded}
          onCheckedChange={handle.api.toggleAll}
        >
          <CheckboxIndicator />
        </Checkbox>
      ),
    },
    "span",
  );
}

interface SelectedCountProps {
  count: number;
}

function MatchingOffer({ count }: SelectedCountProps) {
  const { props, rows, entries, selection } = useDataGrid();
  const messages = useMessages();
  const { matchingCount } = props;
  const offered =
    !entries &&
    !selection.allMatching &&
    props.hasNext &&
    count === rows.length;
  if (!offered || !matchingCount) {
    return null;
  }
  return (
    <Button data-select-matching onClick={selection.selectMatching}>
      <bdi>{messages.selectAllMatching({ rows: matchingCount })}</bdi>
    </Button>
  );
}

function SelectionSummary({ count }: SelectedCountProps) {
  const { props, selection } = useDataGrid();
  const messages = useMessages();
  const locale = useLocale();
  if (selection.allMatching) {
    return (
      <bdi data-selection="matching">
        {messages.allMatchingSelected({ rows: props.matchingCount ?? "" })}
      </bdi>
    );
  }
  return (
    <bdi data-selection="rows" data-value={count}>
      {messages.selectedRows(countParams(count, locale))}
    </bdi>
  );
}

function DataGridSelection({ children }: DataGridSelectionProps) {
  const { handle } = useDataGrid();
  const messages = useMessages();
  return usePart(
    handle,
    "status",
    { id: "selection" },
    withData(
      {
        className: (status: SheetStatus) =>
          status.selectedCount > 0
            ? "qg-selection"
            : "qg-selection qg-selection-empty",
        children: (status: SheetStatus) => (
          <>
            <span role="status">
              <SelectionSummary count={status.selectedCount} />
            </span>
            <MatchingOffer count={status.selectedCount} />
            <Button data-selection-clear onClick={handle.api.clearSelection}>
              <bdi>{messages.clearSelection}</bdi>
            </Button>
            <span className="qg-selection-actions">{children}</span>
          </>
        ),
      },
      { "data-part": "grid-selection" },
    ),
    "div",
  );
}

interface GridFrameProps extends DataGridRootProps {
  rail: RailHandle | null;
  keepRow: number | null;
}

function GridFrame({ children, rail, keepRow, ...props }: GridFrameProps) {
  const { fields, resetKey, selectionKey, onSelectionChange } = props;
  const keyOf = (row: GridRow) => readRowKey({ key: props.keyField }, row);
  const grouped = props.groups ? layoutGroups(props.groups, keyOf) : null;
  const rows = grouped?.rows ?? props.rows;
  const locale = useLocale();
  const currency = useCurrency();
  const { columns: state, update } = useColumnState(props);
  const columns = layoutColumns(fields, state);
  const [menu] = useState(() => createMenuController<GridRow>());
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const [allMatching, setAllMatching] = useState(false);
  const [seenKey, setSeenKey] = useState(resetKey);
  const [seenSelectionKey, setSeenSelectionKey] = useState(selectionKey);
  const [epoch, setEpoch] = useState(0);
  const [selectionEpoch, setSelectionEpoch] = useState(0);
  if (seenKey !== resetKey) {
    setSeenKey(resetKey);
    setEpoch(epoch + 1);
    setAllMatching(false);
  }
  if (seenSelectionKey !== selectionKey) {
    setSeenSelectionKey(selectionKey);
    setSelectionEpoch(selectionEpoch + 1);
    setAllMatching(false);
  }
  const lead =
    SELECT_COLUMN_WIDTH +
    (rail ? REORDER_COLUMN_WIDTH : 0) +
    (props.rowNumbers ? ROW_NUMBER_COLUMN_WIDTH : 0);
  const trail = props.rowActions ? ACTIONS_COLUMN_WIDTH : 0;
  const layout: GridLayout = {
    columns,
    totalWidth: lead + sumWidths(columns) + trail,
    pinnedWidth: sumWidths(columns.filter((column) => column.pinned)),
    lead,
    colspan: columns.length + (props.rowNumbers ? 2 : 1),
    openColumn: columns.findIndex((column) => !column.field.cell),
    layoutKey: `${epoch}:${columns.map((column) => column.field.key).join(",")}`,
  };
  const press = (row: number, target: string) =>
    scroller
      ?.querySelector<HTMLElement>(`[data-row="${row}"] [${target}]`)
      ?.click();
  const opens = Boolean(props.onRowOpen ?? props.rowHref);
  const openRow = (index: number) => {
    const row = rows[index];
    if (row && props.onRowOpen) {
      props.onRowOpen(row);
      return;
    }
    press(index, "data-row-open");
  };
  const handle = usePrimitive(sheet, {
    rows,
    keyField: props.keyField,
    columns: columns.map((column) => column.field),
    locale,
    currency,
    layout: grouped?.layout ?? null,
    keepRow,
    onEndReached: props.onEndReached,
    onSelectedChange: (ids) => {
      const all = allMatching && ids.length > 0 && ids.length === rows.length;
      setAllMatching(all);
      onSelectionChange?.({ ids, allMatching: all });
    },
    onRowOpen: opens ? openRow : undefined,
    onRowMenu: props.rowActions
      ? (row) => press(row, "data-row-actions")
      : undefined,
  });
  const labelOf = (row: GridRow) =>
    formatRowLabel(props, columns[0]?.field, row, locale, currency);

  const entryCount = grouped?.entries.length ?? rows.length;

  useEffect(() => {
    handle.api.virtual.refresh();
  }, [handle, rows, entryCount, layout.layoutKey]);

  useEffect(() => {
    if (epoch === 0) {
      return;
    }
    handle.api.clear();
    scroller?.scrollTo({ top: 0 });
  }, [epoch, handle, scroller]);

  useEffect(() => {
    if (selectionEpoch > 0) {
      handle.api.clearSelection();
    }
  }, [handle, selectionEpoch]);

  const loadedCount = rows.length;
  useEffect(() => {
    if (allMatching && loadedCount > 0) {
      handle.api.selectAll();
    }
  }, [handle, allMatching, loadedCount]);

  const switching = useRef<SwitchingRow | null>(null);
  const { loading, hasNext, onEndReached } = props;
  useEffect(() => {
    const pending = switching.current;
    if (!pending || pending.from === resetKey || loading) {
      return;
    }
    if (props.reorder?.mode !== "ready") {
      switching.current = null;
      return;
    }
    const index = rows.findIndex((row) => keyOf(row) === pending.key);
    if (index < 0 && hasNext && pending.pages < SWITCH_PAGE_LIMIT) {
      pending.pages += 1;
      onEndReached();
      return;
    }
    switching.current = null;
    if (index >= 0) {
      focusHandle(
        scroller,
        pending.key,
        () => handle.api.virtual.scrollToIndex(index),
        SWITCH_FOCUS_FRAMES,
      );
    }
  });

  return (
    <div className="qg-grid" data-part="grid" style={FILL_COLUMN_STYLE}>
      <DataGridContext
        value={{
          props,
          rows,
          entries: grouped?.entries ?? null,
          handle,
          rail,
          menu,
          selection: {
            allMatching,
            selectMatching: () => {
              setAllMatching(true);
              onSelectionChange?.({
                ids: rows.map(keyOf),
                allMatching: true,
              });
            },
          },
          labelOf,
          keyOf,
          switchOrder: (row: GridRow) => {
            switching.current = { key: keyOf(row), from: resetKey, pages: 0 };
            props.onReorderSwitch?.(row);
          },
          state,
          update,
          layout,
          setScroller,
        }}
      >
        {children}
        <RowActionsMenu />
      </DataGridContext>
    </div>
  );
}

interface SwitchingRow {
  key: string;
  from: unknown;
  pages: number;
}

// The grid resets its scroll after a sort change and the row mounts only once the virtualizer reaches it, so the scroll and the look-up repeat over a few frames.
function focusHandle(
  scroller: HTMLElement | null,
  key: string,
  reveal: () => void,
  frames: number,
): void {
  const handle = scroller?.querySelector<HTMLElement>(
    `[data-reorder-handle="${CSS.escape(key)}"]`,
  );
  if (handle) {
    handle.focus({ preventScroll: true });
    handle.scrollIntoView({ block: "nearest" });
    return;
  }
  if (frames > 0) {
    reveal();
    requestAnimationFrame(() => focusHandle(scroller, key, reveal, frames - 1));
  }
}

function formatRowLabel(
  props: DataGridProps,
  first: FieldDef | undefined,
  row: GridRow,
  locale: string,
  currency: string | undefined,
): string {
  if (props.rowLabel) {
    return props.rowLabel(row);
  }
  return first
    ? formatValue(first, row[first.key] ?? null, locale, currency)
    : readRowKey({ key: props.keyField }, row);
}

function orderRows(
  rows: GridRow[],
  order: string[],
  keyOf: (row: GridRow) => string,
): GridRow[] {
  const byId = new Map(rows.map((row) => [keyOf(row), row]));
  const ordered = order.flatMap((id) => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
  return ordered.length === rows.length ? ordered : rows;
}

function ignoreEnd(): void {
  return;
}

function ReorderableGrid(props: DataGridRootProps) {
  const messages = useMessages();
  const locale = useLocale();
  const currency = useCurrency();
  const { rows, onRowReorder } = props;
  const keyOf = (row: GridRow) => readRowKey({ key: props.keyField }, row);
  const ids = rows.map(keyOf);
  const first = props.fields.find((field) => !field.hidden);
  const labelOf = (id: string) => {
    const row = rows.find((item) => keyOf(item) === id);
    return row
      ? formatRowLabel(props, first, row, locale, currency)
      : undefined;
  };
  const rail = usePrimitive(rowRail, {
    order: ids,
    disabled: props.reorder !== undefined && props.reorder.mode !== "ready",
    labelOf,
    describe: (message: ReorderMessage) =>
      messages.reorderSteps[message.type](message),
    onOrderChange: (order) => {
      const move = resolveRowMove(ids, order);
      if (move) {
        onRowReorder?.(move);
      }
    },
  });
  return usePart(
    rail,
    "root",
    {},
    {
      style: { display: "contents" },
      children: (view: RailView) => (
        <GridFrame
          {...props}
          rows={orderRows(rows, view.order, keyOf)}
          onEndReached={view.moving === null ? props.onEndReached : ignoreEnd}
          rail={rail}
          keepRow={
            view.moving === null ? null : view.order.indexOf(view.moving)
          }
        />
      ),
    },
    "div",
  );
}

function DataGridRoot(props: DataGridRootProps) {
  if (props.onRowReorder && !props.groups) {
    return <ReorderableGrid {...props} />;
  }
  return <GridFrame {...props} rail={null} keepRow={null} />;
}

function DataGridToolbar({ children }: DataGridToolbarProps) {
  return <div className="qg-grid-toolbar">{children}</div>;
}

function DataGridStatus() {
  const { props, rows, handle } = useDataGrid();
  const messages = useMessages();
  const none = (value: string) => (value === "none" ? messages.none : value);
  return usePart(
    handle,
    "status",
    {},
    withData(
      {
        className: "qg-status",
        children: (status: SheetStatus) => (
          <>
            <span className="qg-status-feed">
              <LoadedText
                rows={rows}
                loading={props.loading}
                pages={props.pages}
              />
              <FeedProgress />
              <ReorderError />
            </span>
            <span className="qg-status-sheet">
              <bdi data-status="selected" data-value={status.selectedCount}>
                {messages.selected({ count: status.selectedCount })}
              </bdi>
              <bdi data-status="active" data-value={status.active}>
                {messages.activeCell({ cell: none(status.active) })}
              </bdi>
              <bdi data-status="range" data-value={status.range}>
                {messages.cellRange({ range: none(status.range) })}
              </bdi>
            </span>
            <pre data-status="copied" hidden>
              {status.copied}
            </pre>
          </>
        ),
      },
      { "data-part": "grid-status" },
    ),
    "div",
  );
}

function DataGridColumnsMenu() {
  const { props, state, update } = useDataGrid();
  return (
    <ColumnsMenu
      fields={props.fields}
      columns={state}
      onColumnsChange={(next) => update(() => next)}
    />
  );
}

const HEADER_CELL_STYLE = { ...LEAD_CELL_STYLE, zIndex: 3 };

function ReorderHeaderCell() {
  const { props, rail } = useDataGrid();
  const messages = useMessages();
  if (!rail) {
    return null;
  }
  return (
    <div
      className="qg-header-cell qg-reorder-cell"
      role="columnheader"
      aria-label={messages.reorderColumn}
      title={props.reorder?.reason ?? messages.reorderHelp}
      data-reorder-header
      data-unavailable={props.reorder?.mode === "held" ? "" : undefined}
      style={{
        ...HEADER_CELL_STYLE,
        insetInlineStart: SELECT_COLUMN_WIDTH,
        width: REORDER_COLUMN_WIDTH,
      }}
    />
  );
}

function RowNumberHeaderCell() {
  const { props, layout } = useDataGrid();
  const messages = useMessages();
  if (!props.rowNumbers) {
    return null;
  }
  return (
    <div
      className="qg-header-cell qg-row-number-cell"
      role="columnheader"
      aria-label={messages.rowNumberColumn}
      data-row-number-header
      style={{
        ...HEADER_CELL_STYLE,
        insetInlineStart: layout.lead - ROW_NUMBER_COLUMN_WIDTH,
        width: ROW_NUMBER_COLUMN_WIDTH,
      }}
    >
      <bdi>{messages.rowNumberHeader}</bdi>
    </div>
  );
}

function ActionsHeaderCell() {
  const { props } = useDataGrid();
  const messages = useMessages();
  if (!props.rowActions) {
    return null;
  }
  return (
    <div
      className="qg-header-cell qg-actions-cell"
      role="columnheader"
      aria-label={messages.rowActionsColumn}
      style={{
        ...HEADER_CELL_STYLE,
        insetInlineEnd: 0,
        width: ACTIONS_COLUMN_WIDTH,
      }}
    />
  );
}

function DataGridTotals({ totals }: DataGridTotalsProps) {
  const { props, layout } = useDataGrid();
  return (
    <GridTotals
      totals={totals}
      columns={layout.columns}
      lead={layout.lead}
      trail={props.rowActions ? ACTIONS_COLUMN_WIDTH : 0}
      totalWidth={layout.totalWidth}
    />
  );
}

function DataGridBody({ children }: DataGridBodyProps) {
  const { props, handle, update, layout, setScroller } = useDataGrid();
  const [tooltip] = useState(createCellTooltip);
  const controls: HeaderControls = {
    sort: props.sort,
    sorts: props.sorts,
    sortableFields: props.sortableFields,
    addableSortFields: props.addableSortFields,
    sortReasons: props.sortReasons,
    onSortChange: props.onSortChange,
    onSortAdd: props.onSortAdd,
    onSortRemove: props.onSortRemove,
    filters: props.filters,
    activeFilters: props.activeFilters,
    onPin: (key, pinned) =>
      update((current) => patchColumn(current, key, { pinned })),
    onHide: (key) =>
      update((current) => patchColumn(current, key, { visible: false })),
    onResize: (key, width) =>
      update((current) =>
        patchColumn(current, key, { width: clampWidth(width) }),
      ),
    onReorder: (keys) => update((current) => reorderColumns(current, keys)),
  };
  return usePart(
    handle,
    "root",
    {},
    withData(
      {
        ref: setScroller,
        className: "qg-grid-scroller",
        onPointerOver: tooltip.onPointerOver,
        onPointerOut: tooltip.onPointerOut,
        onFocus: tooltip.onFocus,
        onBlur: tooltip.onBlur,
        onScroll: tooltip.onScroll,
        style: {
          position: "relative" as const,
          display: "flex",
          flexDirection: "column" as const,
          overflow: "auto",
          minHeight: 0,
          flex: "1 1 0%",
          scrollPaddingTop: HEADER_HEIGHT,
          scrollPaddingInlineStart: layout.lead + layout.pinnedWidth,
          scrollPaddingBottom: children ? TOTAL_ROW_HEIGHT : undefined,
        },
        children: (
          <>
            <GridHeader
              columns={layout.columns}
              controls={controls}
              totalWidth={layout.totalWidth}
              lead={layout.lead}
              selectAll={<SelectAll />}
              leading={
                <>
                  <ReorderHeaderCell />
                  <RowNumberHeaderCell />
                </>
              }
              trailing={<ActionsHeaderCell />}
            />
            <GridBody />
            {children}
            <CellTooltipContent controller={tooltip.controller} />
          </>
        ),
      },
      { "data-part": "grid-scroller" },
    ),
    "div",
  );
}

export function DataGridDefaultParts({ children }: DataGridBodyProps) {
  return (
    <>
      <DataGridToolbar>
        <DataGridStatus />
        <DataGridColumnsMenu />
      </DataGridToolbar>
      <DataGridSelection />
      <DataGridBody>{children}</DataGridBody>
    </>
  );
}

export interface DefaultDataGridProps extends DataGridProps {
  totals?: TotalCell[];
}

function DefaultDataGrid({ totals, ...props }: DefaultDataGridProps) {
  return (
    <DataGridRoot {...props}>
      <DataGridDefaultParts>
        {totals?.length ? <DataGridTotals totals={totals} /> : null}
      </DataGridDefaultParts>
    </DataGridRoot>
  );
}

export const DataGrid = Object.assign(DefaultDataGrid, {
  Root: DataGridRoot,
  Toolbar: DataGridToolbar,
  Status: DataGridStatus,
  ColumnsMenu: DataGridColumnsMenu,
  Selection: DataGridSelection,
  Body: DataGridBody,
  Totals: DataGridTotals,
});
