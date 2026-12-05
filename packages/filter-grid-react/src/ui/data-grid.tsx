"use client";

import type { GridCell, ReorderMessage, VirtualItem } from "@ui-sdk/core";
import { Button } from "@ui-sdk/react/button";
import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { createMenuController, type MenuController } from "@ui-sdk/react/menu";
import {
  usePart,
  usePrimitive,
  type PrimitiveHandle,
} from "@ui-sdk/react/primitive";
import {
  createContext,
  use,
  useDeferredValue,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";

import {
  BLANK_GROUP,
  createGroupStore,
  encodeQuery,
  formatAverage,
  formatCount,
  formatSum,
  formatValue,
  getField,
  listAllowedOps,
  listFilteredFields,
  listGridFilters,
  listSortableFields,
  listTotalFields,
  manualOrderAction,
  readRowKey,
  resolveKeyField,
  resolveRowMove,
  toProblem,
  type BaseGridDef,
  type GroupHeader,
  type GroupNode,
  type Problem,
  type QueryState,
  type GridRow,
  type ReorderMode,
  type RowMove,
  type SortDirection,
  type SortState,
  type BaseFieldDef,
} from "@kikstart/filter-grid";

import { FieldCell } from "./cells.tsx";
import {
  clampWidth,
  layoutColumns,
  patchColumn,
  reorderColumns,
  defaultColumns,
  normalizeColumns,
  type ColumnState,
  type ColumnUpdate,
  type GridColumn,
} from "@kikstart/filter-grid";
import { CellTooltipContent, createCellTooltip } from "./cell-tooltip.tsx";
import { ColumnsPopover } from "./columns-menu.tsx";
import {
  useFilterGridActions,
  useFilterGridMeta,
} from "../provider/filter-grid-context.tsx";
import {
  useAvailability,
  useCapabilities,
  useColumns,
  useExplain,
  useFormatGridProblem,
  useQueryState,
  useReorderAvailability,
  useRowsState,
} from "../provider/filter-grid-hooks.ts";
import { useTotalCells, type TotalCell } from "./count-display.tsx";
import { FieldFilter, isFilterOffered } from "./field-filter.tsx";
import {
  FeedError,
  FeedNotice,
  isWindowBlank,
  LoadedText,
} from "./feed-notice.tsx";
import type { CellRenderer, GridCells, RowWindow } from "./fields.ts";
import {
  GridEditContext,
  type EditCellView,
  type EditRowView,
  type GridEditing,
} from "./grid-edit.ts";
import {
  GridHeader,
  SELECT_COLUMN_WIDTH,
  type HeaderControls,
} from "./grid-header.tsx";
import {
  HEADER_HEIGHT,
  sheet,
  type EditSheet,
  type RowView,
  type SheetLayout,
} from "@kikstart/filter-grid/ui";
import { ChevronDownIcon, ChevronRightIcon, GripIcon } from "./icons.tsx";
import {
  formatCell,
  formatList,
  formatRows,
  useCurrency,
  useLocale,
  useFormat,
  type Format,
} from "./messages.tsx";
import { GridTotals, TOTAL_ROW_HEIGHT } from "./grid-totals.tsx";
import {
  RowActionsMenu,
  RowActionsTrigger,
  RowCheck,
  RowOpen,
  SelectionBarContent,
  selectionBarClass,
} from "./row-features.tsx";
import { FILL_COLUMN_STYLE, withData } from "./part-props.ts";
import { rowRail, type RailView } from "@kikstart/filter-grid/ui";
import { useGridSelection, useRowWindow } from "./use-grid-feed.ts";
import { useLatest } from "./use-latest.ts";
import { useStoreValue } from "./use-store-value.ts";
import { useVirtualItems } from "./use-virtual-items.ts";

type SheetHandle = PrimitiveHandle<typeof sheet>;
type RailHandle = PrimitiveHandle<typeof rowRail>;
interface Column extends GridColumn<BaseFieldDef> {
  cell: CellRenderer | null;
}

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
  depth?: number;
  expanded: boolean;
  children?: GridGroup[];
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

interface GridModel extends RowWindow {
  fields: BaseFieldDef[];
  cells?: GridCells;
  groups?: GridGroup[];
  onGroupToggle?: (key: string) => void;
  onGroupLoadMore?: (key: string) => void;
  truncated?: boolean;
  resetKey?: unknown;
  columns?: ColumnState[];
  onColumnsChange?: (columns: ColumnState[]) => void;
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

interface GridModelProps extends GridModel {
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

interface GridTotalsRowProps {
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
  | { type: "row"; key: string; row: number }
  | { type: "group"; key: string; group: GridGroup }
  | { type: "more"; key: string; group: GridGroup };

interface GroupedRows {
  rows: GridRow[];
  entries: GridEntry[];
  layout: SheetLayout;
}

function needsMoreRow(group: GridGroup): boolean {
  return group.hasNext || group.loading || Boolean(group.error);
}

export function layoutGroups(
  groups: GridGroup[],
  keyOf: (row: GridRow) => string,
): GroupedRows {
  const rows: GridRow[] = [];
  const entries: GridEntry[] = [];
  const rowItems: number[] = [];
  const place = (level: GridGroup[]) => {
    for (const group of level) {
      entries.push({ type: "group", key: `group:${group.key}`, group });
      if (!group.expanded) {
        continue;
      }
      if (group.children) {
        place(group.children);
        continue;
      }
      for (const row of group.rows) {
        rowItems.push(entries.length);
        entries.push({ type: "row", key: keyOf(row), row: rows.length });
        rows.push(row);
      }
      if (needsMoreRow(group)) {
        entries.push({ type: "more", key: `more:${group.key}`, group });
      }
    }
  };
  place(groups);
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
  props: GridModel;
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
  return (
    <div
      className="qg-cell qg-select-cell"
      style={{
        ...LEAD_CELL_STYLE,
        insetInlineStart: 0,
        width: SELECT_COLUMN_WIDTH,
      }}
    >
      <RowCheck
        id={keyOf(row)}
        checked={view.selected}
        onPress={(event) => handle.api.pressRow(keyOf(row), event)}
      />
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
  const format = useFormat();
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
          ? format("reorder-switch")
          : format("reorder-row", { label: labelOf(row) }),
        "aria-disabled": mode === "unavailable" ? true : undefined,
        tabIndex: reachable ? 0 : -1,
        title: switches
          ? format("reorder-switch")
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

interface OpenTargetProps extends RowCellProps {
  children: ReactNode;
}

function OpenTarget({ row, children }: OpenTargetProps) {
  const { props, keyOf } = useDataGrid();
  return (
    <RowOpen
      row={row}
      id={keyOf(row)}
      onRowOpen={props.onRowOpen}
      rowHref={props.rowHref}
    >
      {children}
    </RowOpen>
  );
}

function ActionsCell({ row, reachable }: ReachableProps) {
  const { props, menu, labelOf, keyOf } = useDataGrid();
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
      <RowActionsTrigger
        controller={menu}
        row={row}
        id={keyOf(row)}
        label={labelOf(row)}
        tabIndex={reachable ? 0 : -1}
      />
    </div>
  );
}

function GridActionsMenu() {
  const { props, menu } = useDataGrid();
  return (
    <RowActionsMenu
      controller={menu}
      rowActions={props.rowActions}
      onRowAction={props.onRowAction}
    />
  );
}

interface CellContentProps extends RowCellProps {
  column: Column;
  opens: boolean;
}

function CellContent({ column, row, opens }: CellContentProps) {
  const value = row[column.field.key] ?? null;
  if (!opens) {
    return (
      <FieldCell
        field={column.field}
        cell={column.cell}
        value={value}
        row={row}
      />
    );
  }
  return (
    <OpenTarget row={row}>
      <FieldCell
        field={column.field}
        cell={column.cell}
        value={value}
        row={row}
      />
    </OpenTarget>
  );
}

interface CellBodyProps extends CellContentProps {
  edit: EditCellView | null;
  index: number;
}

function CellBody({ edit, column, row, opens, index }: CellBodyProps) {
  const editing = use(GridEditContext);
  if (edit?.editing && editing) {
    return <editing.Editor row={row} index={index} field={column.field} />;
  }
  if (edit && edit.text !== null) {
    return <bdi>{edit.text}</bdi>;
  }
  return <CellContent column={column} row={row} opens={opens && !edit} />;
}

interface RowCellsProps {
  view: RowView;
  row: GridRow;
  index: number;
  columns: Column[];
}

function RowCells(props: RowCellsProps) {
  const editing = use(GridEditContext);
  if (!editing) {
    return <CellList {...props} edit={null} />;
  }
  return (
    <editing.Row row={props.row} index={props.index}>
      {(edit) => <CellList {...props} edit={edit} />}
    </editing.Row>
  );
}

// Only a drafted cell or the application's own cell needs the row with drafts laid over it; every other cell keeps the loaded row, so its drawing is reused.
function resolveCellRow(
  column: Column,
  row: GridRow,
  edit: EditRowView | null,
  cellEdit: EditCellView | null,
): GridRow {
  if (!edit || (!cellEdit?.mark && !column.cell)) {
    return row;
  }
  return edit.row;
}

interface CellListProps extends RowCellsProps {
  edit: EditRowView | null;
}

function CellList({ view, row, index, columns, edit }: CellListProps) {
  const { layout } = useDataGrid();
  const reachable = view.cells.some((cell) => cell.tabIndex === 0);
  return (
    <>
      <SelectCell row={row} view={view} />
      <ReorderCell row={row} reachable={reachable} />
      <RowNumberCell index={index} />
      {columns.map((column, col) => {
        const cell = view.cells[col];
        const cellEdit = edit?.cells[column.field.key] ?? null;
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
            data-edit={cellEdit?.mark ?? undefined}
            data-unmatched={edit?.unmatched ? "" : undefined}
            title={cellEdit?.reason ?? undefined}
            data-readonly={cellEdit?.readOnly ? "" : undefined}
            data-editing={cellEdit?.editing ? "" : undefined}
            aria-selected={cell?.selected ?? false}
            aria-readonly={cellEdit ? cellEdit.readOnly : undefined}
            aria-invalid={cellEdit?.mark === "invalid" ? true : undefined}
            aria-describedby={cellEdit?.describedBy ?? undefined}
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
            <CellBody
              edit={cellEdit}
              column={column}
              row={resolveCellRow(column, row, edit, cellEdit)}
              index={index}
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

interface MeasuredRow {
  item: number;
  stop: () => void;
  refs: number;
}

const measuredRows = new WeakMap<HTMLElement, MeasuredRow>();

// A row part attaches its ref again as it renders and the virtualizer already watches a measured row for resizes, so an element is measured once and let go only when it has left the page.
function measureRow(
  handle: SheetHandle,
  item: number,
  el: HTMLElement | null,
): (() => void) | undefined {
  if (!el) {
    return undefined;
  }
  const known = measuredRows.get(el);
  if (known && known.item !== item) {
    known.stop();
  }
  const entry: MeasuredRow =
    known?.item === item
      ? known
      : { item, stop: handle.api.virtual.measure(item, el), refs: 0 };
  entry.refs += 1;
  measuredRows.set(el, entry);
  return () => {
    entry.refs -= 1;
    setTimeout(() => {
      const gone = entry.refs === 0 && !el.isConnected;
      if (gone && measuredRows.get(el) === entry) {
        entry.stop();
        measuredRows.delete(el);
      }
    }, 0);
  };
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
        ref: (el: HTMLDivElement | null) => measureRow(handle, item, el),
        className: "qg-row",
        style: rowStyle(start, layout),
        onContextMenu: props.rowActions ? openMenu : undefined,
        children: (view: RowView) => (
          <RowCells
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

const EDIT_FOCUS_FRAMES = 12;

// A cell the grid has just scrolled to mounts a frame or two later, so the focus is tried again until it is there.
// An element the virtualizer has not mounted yet is looked up again each frame until it appears or the frames run out.
function whenMounted(
  find: () => HTMLElement | null,
  frames: number,
  found: (el: HTMLElement) => void,
  missed: () => void = () => undefined,
): void {
  const el = find();
  if (el) {
    found(el);
    return;
  }
  if (frames > 0) {
    missed();
    requestAnimationFrame(() => whenMounted(find, frames - 1, found, missed));
  }
}

function focusCellElement(find: () => HTMLElement | null, frames: number) {
  whenMounted(find, frames, (el) => el.focus());
}

function findCellIn(
  scroller: HTMLElement | null,
  cell: GridCell,
): HTMLElement | null {
  return (
    scroller?.querySelector<HTMLElement>(
      `[data-row="${cell.row}"] [data-col="${cell.col}"]`,
    ) ?? null
  );
}

function useEditSheet(
  editing: GridEditing | null | undefined,
  handle: SheetHandle,
  scroller: HTMLDivElement | null,
  rows: GridRow[],
  fields: BaseFieldDef[],
): void {
  const latest = useLatest({ rows, fields });
  useEffect(() => {
    if (!editing) {
      return;
    }
    const findCell = (cell: GridCell) => findCellIn(scroller, cell);
    const sheetAccess: EditSheet = {
      subscribe: handle.instance.subscribe,
      getActive: () => handle.instance.get().active,
      getBounds: () => handle.api.range.bounds(handle.instance.get()),
      focusCell: (cell, keepRange = false) => {
        if (!keepRange) {
          handle.api.range.select(null);
        }
        handle.api.grid.focus(cell, { reason: "imperative" });
        focusCellElement(() => findCell(cell), EDIT_FOCUS_FRAMES);
      },
      selectRange: (anchor, end) => handle.api.range.select({ anchor, end }),
      listRows: () => latest.current.rows,
      listFields: () => latest.current.fields,
      getCellElement: findCell,
    };
    return editing.attachSheet(sheetAccess);
  }, [editing, handle, scroller, latest]);

  // The rows are drawn again when the mode changes, so focus that fell to the page goes back to the selected cell.
  const mode = Boolean(editing);
  const previousMode = useRef(mode);
  useEffect(() => {
    if (previousMode.current === mode) {
      return;
    }
    previousMode.current = mode;
    const active = handle.instance.get().active;
    const lost =
      document.activeElement === null ||
      document.activeElement === document.body;
    if (!active || !lost) {
      return;
    }
    focusCellElement(() => findCellIn(scroller, active), EDIT_FOCUS_FRAMES);
  }, [mode, handle, scroller]);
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
  const format = useFormat();
  return (
    <div
      ref={(el) => handle.api.virtual.measure(item, el)}
      className="qg-group-row"
      role="row"
      data-group={group.key}
      data-depth={group.depth ?? 0}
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
          aria-label={format("group-toggle", { label: group.label })}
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
  const format = useFormat();
  if (group.error) {
    return (
      <bdi className="qg-notice-error" data-group-error={group.key}>
        {group.error}
      </bdi>
    );
  }
  if (group.loading) {
    return <bdi data-group-loading={group.key}>{format("feed-loading")}</bdi>;
  }
  return (
    <Button
      data-group-more={group.key}
      onClick={() => props.onGroupLoadMore?.(group.key)}
    >
      {format("group-load-more")}
    </Button>
  );
}

function GroupMoreRow({ handle, item, start, group, layout }: GroupRowProps) {
  return (
    <div
      ref={(el) => handle.api.virtual.measure(item, el)}
      className="qg-group-more"
      role="row"
      data-depth={group.depth ?? 0}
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
  if (entry.type === "group") {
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
  if (entry.type === "more") {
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
  const { props, layout, rail } = useDataGrid();
  return (
    <div
      className="qg-rows"
      role="rowgroup"
      data-part="grid-rows"
      data-stale={props.error ? "" : undefined}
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

interface VirtualRowsProps {
  items: VirtualItem[];
  size: number;
}

function LiveRows() {
  const { handle } = useDataGrid();
  const { items, size } = useVirtualItems(handle.api.virtual);
  return <VirtualRows items={items} size={size} />;
}

// In Edit mode a move that scrolls paints from the rows already mounted, and the row entering the overscan mounts right after, so a key press never waits on a row nobody can see yet.
function EditingRows() {
  const { handle } = useDataGrid();
  const { items, size } = useVirtualItems(handle.api.virtual);
  return <VirtualRows items={useDeferredValue(items)} size={size} />;
}

function GridRows() {
  const editing = use(GridEditContext);
  if (editing) {
    return <EditingRows />;
  }
  return <LiveRows />;
}

function VirtualRows({ items, size }: VirtualRowsProps) {
  const { rows, handle, layout } = useDataGrid();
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
  const format = useFormat();
  if (props.error) {
    return <span data-status="feed" />;
  }
  if (props.loading) {
    return <bdi data-status="feed">{format("feed-loading")}</bdi>;
  }
  if (props.truncated) {
    return <bdi data-status="feed">{format("feed-truncated")}</bdi>;
  }
  if (!props.hasNext && !entries) {
    return <bdi data-status="feed">{format("feed-end")}</bdi>;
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
  const format = useFormat();
  const loaded = rows.length;
  return usePart(
    handle,
    "status",
    { id: "select-all" },
    {
      children: (status: SheetStatus) => (
        <Checkbox
          aria-label={format("select-all")}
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

interface GridSelectionContentProps {
  count: number;
  children?: ReactNode;
}

function GridSelectionContent({ count, children }: GridSelectionContentProps) {
  const { props, rows, entries, handle, selection } = useDataGrid();
  return (
    <SelectionBarContent
      count={count}
      allMatching={selection.allMatching}
      matchingCount={props.matchingCount}
      canSelectMatching={!entries && props.hasNext && count === rows.length}
      onSelectMatching={selection.selectMatching}
      onClear={handle.api.clearSelection}
    >
      {children}
    </SelectionBarContent>
  );
}

function DataGridSelection({ children }: DataGridSelectionProps) {
  const { handle } = useDataGrid();
  return usePart(
    handle,
    "status",
    { id: "selection" },
    withData(
      {
        className: (status: SheetStatus) =>
          selectionBarClass(status.selectedCount),
        children: (status: SheetStatus) => (
          <GridSelectionContent count={status.selectedCount}>
            {children}
          </GridSelectionContent>
        ),
      },
      { "data-part": "grid-selection" },
    ),
    "div",
  );
}

interface GridFrameProps extends GridModelProps {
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
  const editing = use(GridEditContext);
  const { state: storedColumns, store } = useColumns();
  const state =
    normalizeColumns(fields, storedColumns) ?? defaultColumns(fields);
  const update = (change: ColumnUpdate) =>
    store.setColumns(
      change(
        normalizeColumns(fields, store.getColumns()) ?? defaultColumns(fields),
      ),
    );
  const columns: Column[] = layoutColumns(fields, state).map((column) => ({
    ...column,
    cell: props.cells?.[column.field.key] ?? null,
  }));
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
  // Rows are keyed by the mode: a row binds its cells once, and entering or leaving Edit mode draws them through another component.
  const editMode = editing ? "edit" : "read";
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
    openColumn: columns.findIndex((column) => !column.cell),
    layoutKey: `${epoch}:${editMode}:${columns.map((column) => column.field.key).join(",")}`,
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
    onCellKey: editing?.onCellKeyDown,
    onCellDoubleClick: editing?.onCellDoubleClick,
  });
  useEditSheet(
    editing,
    handle,
    scroller,
    rows,
    columns.map((column) => column.field),
  );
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
    <div
      className="qg-grid"
      data-part="grid"
      data-editing={editing ? "" : undefined}
      style={FILL_COLUMN_STYLE}
    >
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
        <GridActionsMenu />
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
  whenMounted(
    () =>
      scroller?.querySelector<HTMLElement>(
        `[data-reorder-handle="${CSS.escape(key)}"]`,
      ) ?? null,
    frames,
    (handle) => {
      handle.focus({ preventScroll: true });
      handle.scrollIntoView({ block: "nearest" });
    },
    reveal,
  );
}

function formatRowLabel(
  props: GridModel,
  first: BaseFieldDef | undefined,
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

function ReorderableGrid(props: GridModelProps) {
  const format = useFormat();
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
      format(`reorder-steps.${message.type}`, {
        label: message.label,
        position: message.position,
        total: message.total,
      }),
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

function GridModelRoot(props: GridModelProps) {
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
  const format = useFormat();
  const none = (value: string) => (value === "none" ? format("none") : value);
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
                error={props.error}
              />
              <FeedError rows={rows} error={props.error} />
              <FeedProgress />
              <ReorderError />
            </span>
            <span className="qg-status-sheet">
              <bdi data-status="selected" data-value={status.selectedCount}>
                {format("selected", { count: status.selectedCount })}
              </bdi>
              <bdi data-status="active" data-value={status.active}>
                {format("active-cell", { cell: none(status.active) })}
              </bdi>
              <bdi data-status="range" data-value={status.range}>
                {format("cell-range", { range: none(status.range) })}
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
  const { props } = useDataGrid();
  return <ColumnsPopover filterableFields={Object.keys(props.filters ?? {})} />;
}

const HEADER_CELL_STYLE = { ...LEAD_CELL_STYLE, zIndex: 3 };

function ReorderHeaderCell() {
  const { props, rail } = useDataGrid();
  const format = useFormat();
  if (!rail) {
    return null;
  }
  return (
    <div
      className="qg-header-cell qg-reorder-cell"
      role="columnheader"
      aria-label={format("reorder-column")}
      title={props.reorder?.reason ?? format("reorder-help")}
      data-reorder-header
      data-unavailable={props.reorder?.mode === "unavailable" ? "" : undefined}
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
  const format = useFormat();
  if (!props.rowNumbers) {
    return null;
  }
  return (
    <div
      className="qg-header-cell qg-row-number-cell"
      role="columnheader"
      aria-label={format("row-number-column")}
      data-row-number-header
      style={{
        ...HEADER_CELL_STYLE,
        insetInlineStart: layout.lead - ROW_NUMBER_COLUMN_WIDTH,
        width: ROW_NUMBER_COLUMN_WIDTH,
      }}
    >
      <bdi>{format("row-number-header")}</bdi>
    </div>
  );
}

function ActionsHeaderCell() {
  const { props } = useDataGrid();
  const format = useFormat();
  if (!props.rowActions) {
    return null;
  }
  return (
    <div
      className="qg-header-cell qg-actions-cell"
      role="columnheader"
      aria-label={format("row-actions-column")}
      style={{
        ...HEADER_CELL_STYLE,
        insetInlineEnd: 0,
        width: ACTIONS_COLUMN_WIDTH,
      }}
    />
  );
}

function GridTotalsRow({ totals }: GridTotalsRowProps) {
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
  const editing = use(GridEditContext);
  const [tooltip] = useState(createCellTooltip);
  const patch = (key: string, change: Partial<ColumnState>) =>
    update((current) => patchColumn(current, key, change));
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
    readOnly: editing?.readOnly,
    onPin: (key, pinned) => patch(key, { pinned }),
    onHide: (key) => patch(key, { visible: false }),
    onResize: (key, width) => patch(key, { width: clampWidth(width) }),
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

function DefaultPartsFrame({ children }: DataGridBodyProps) {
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

export type DataGridProps = Pick<
  GridModel,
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

interface ReorderFailure {
  problem: Problem;
  query: QueryState;
}

function useGridReorder() {
  const { def } = useFilterGridMeta();
  const format = useFormat();
  const formatGridProblem = useFormatGridProblem();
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
        ? format("reorder-failed", {
            reason: formatGridProblem(problem),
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

const sortableKeys = new WeakMap<BaseGridDef, Set<string>>();

// Read once per def, not on every page of rows, so the header controls keep their identity.
function listSortableKeys(def: BaseGridDef): Set<string> {
  const keys =
    sortableKeys.get(def) ??
    new Set(listSortableFields(def).map((field) => field.key));
  sortableKeys.set(def, keys);
  return keys;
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
  const sortable = listSortableKeys(def);
  const sortReasons = useSortReasons(sortable);
  return {
    fields: def.fields,
    keyField: resolveKeyField(def),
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
      listGridFilters(def).flatMap((filter) => {
        const field = getField(def, filter.field);
        const offered =
          field !== null &&
          listAllowedOps(source.capabilities, field.key).length > 0 &&
          isFilterOffered(field, source.features, filter);
        return offered
          ? [
              [
                filter.field,
                <FieldFilter key={filter.field} field={field} def={filter} />,
              ],
            ]
          : [];
      }),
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
    <GridModelRoot
      {...host}
      {...controls}
      {...rowWindow}
      {...selection}
      {...reorder}
      resetKey={state.query}
    >
      {children}
    </GridModelRoot>
  );
}

function formatGroupLabel(
  format: Format,
  field: BaseFieldDef | null,
  header: GroupHeader,
  locale: string,
  currency: string | undefined,
): string {
  if (field?.nullable && header.value === BLANK_GROUP) {
    return format("blank-value");
  }
  if (header.label !== null) {
    return header.label;
  }
  return field
    ? formatCell(format, field, header.value, locale, currency)
    : header.value;
}

function formatGroupSums(
  format: Format,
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
      const sum = `${format("total-sum", { label: field.label })} ${formatSum(field, sums[field.key] ?? 0, locale, currency)}`;
      const average = group.averages?.[field.key] ?? null;
      return average === null
        ? [sum]
        : [
            sum,
            `${format("total-average", { label: field.label })} ${formatAverage(field, average, locale, currency)}`,
          ];
    }),
    "unit",
  );
}

interface GroupFormat {
  format: Format;
  formatGridProblem: (problem: Problem) => string;
  fields: (BaseFieldDef | null)[];
  totals: BaseFieldDef[];
  locale: string;
  currency: string | undefined;
}

function toGridGroup(group: GroupNode, context: GroupFormat): GridGroup {
  const { format, formatGridProblem, locale, currency } = context;
  const depth = group.path.length - 1;
  return {
    key: group.key,
    depth,
    label: formatGroupLabel(
      format,
      context.fields[depth] ?? null,
      group.header,
      locale,
      currency,
    ),
    count: formatRows(format, group.header.count, group.header.capped),
    detail: formatGroupSums(format, context.totals, group, locale, currency),
    expanded: group.expanded,
    children: group.children?.map((child) => toGridGroup(child, context)),
    rows: group.rows,
    hasNext: group.hasNext,
    loading: group.status === "loading",
    error: group.error ? formatGridProblem(group.error) : null,
  };
}

function GroupedRoot({ children, ...host }: DataGridRootProps) {
  const { def, source } = useFilterGridMeta();
  const query = useQueryState();
  const format = useFormat();
  const formatGridProblem = useFormatGridProblem();
  const locale = useLocale();
  const currency = useCurrency();
  const controls = useGridControls();
  const { onSelectionChange, selectionKey } = useGridSelection();
  const [groupStore] = useState(() => createGroupStore(def, source, query));
  const state = useStoreValue(groupStore.subscribe, groupStore.getState);
  const context: GroupFormat = {
    format,
    formatGridProblem,
    fields: query.group.map((key) => getField(def, key)),
    totals: listTotalFields(def),
    locale,
    currency,
  };
  return (
    <GridModelRoot
      {...host}
      {...controls}
      onSelectionChange={onSelectionChange}
      selectionKey={selectionKey}
      rows={[]}
      hasNext={false}
      onEndReached={ignoreEnd}
      loading={state.status === "loading"}
      pages={state.loaded ? undefined : 0}
      error={state.error ? formatGridProblem(state.error) : null}
      truncated={state.truncated}
      resetKey={groupStore}
      groups={state.groups.map((group) => toGridGroup(group, context))}
      onGroupToggle={groupStore.toggle}
      onGroupLoadMore={groupStore.loadMore}
    >
      {children}
    </GridModelRoot>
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
  return <GridTotalsRow totals={useTotalCells()} />;
}

function useHasTotals(): boolean {
  const { def } = useFilterGridMeta();
  return listTotalFields(def).length > 0;
}

function DataGridBodyWithTotals() {
  if (!useHasTotals()) {
    return <DataGridBody />;
  }
  return (
    <DataGridBody>
      <DataGridTotals />
    </DataGridBody>
  );
}

function DefaultParts() {
  if (!useHasTotals()) {
    return <DefaultPartsFrame />;
  }
  return (
    <DefaultPartsFrame>
      <DataGridTotals />
    </DefaultPartsFrame>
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
  Toolbar: DataGridToolbar,
  Status: DataGridStatus,
  ColumnsMenu: DataGridColumnsMenu,
  Selection: DataGridSelection,
  Body: DataGridBodyWithTotals,
  Totals: DataGridTotals,
});
