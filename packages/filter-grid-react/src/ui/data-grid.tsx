"use client";

import type { GridCell, ReorderMessage, VirtualItem } from "@ui-sdk/core";
import { Button } from "@ui-sdk/react/button";
import { createMenuController, type MenuController } from "@ui-sdk/react/menu";
import {
  usePart,
  usePrimitive,
  type PrimitiveHandle,
} from "@ui-sdk/react/primitive";
import {
  Children,
  createContext,
  isValidElement,
  use,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";

import {
  normalizeOpenRowKey,
  BLANK_GROUP,
  canSelectMatching,
  formatCount,
  formatValue,
  getField,
  listFilteredFields,
  listSortableFields,
  planHeaderSortPress,
  listTotalFields,
  manualOrderAction,
  readRowKey,
  resolveKeyField,
  resolveRowMove,
  toGroupLayout,
  toProblem,
  toWireValue,
  type BaseGridDef,
  type GroupHeader,
  type GroupLayout,
  type GroupMore,
  type GroupNode,
  type GroupStore,
  type GroupStoreState,
  type Problem,
  type QueryState,
  type GridRow,
  type GridValue,
  type ValueFormat,
  type ReorderMode,
  type RowMove,
  type SortDirection,
  type BaseFieldDef,
  getFieldValue,
  isCalculatedField,
} from "@kikstart/filter-grid";
import { formatCell, type Format } from "@kikstart/filter-grid/messages";

import { FieldCell } from "./cells.tsx";
import {
  clampWidth,
  sameJson,
  patchColumn,
  reorderColumns,
  type ColumnState,
  type ColumnUpdate,
  type GridColumn,
} from "@kikstart/filter-grid";
import { CellTooltipContent, createCellTooltip } from "./cell-tooltip.tsx";
import { observeColumnFloors } from "./column-floors.ts";
import { ColumnsMenu } from "./columns-menu.tsx";
import {
  useFilterGridActions,
  useFilterGridMeta,
  useFilterGridState,
} from "../provider/filter-grid-context.tsx";
import {
  useAvailability,
  useCapabilities,
  useColumns,
  useEditLock,
  useExplain,
  useFormatGridProblem,
  useShownOpenRowKey,
  useQueryState,
  useReorderAvailability,
  useRowOpener,
} from "../provider/filter-grid-hooks.ts";
import { useTotalCells, type TotalCell } from "./count-display.tsx";
import { useOfferedFilters } from "./field-filter.tsx";
import {
  FeedError,
  FeedNotice,
  isWindowBlank,
  LoadedStatus,
} from "./feed-notice.tsx";
import type { CellRenderer, GridCells, RowWindow } from "./fields.ts";
import {
  GridEditContext,
  type EditCellView,
  type EditRowView,
  type GridEditing,
} from "./grid-edit.ts";
import { GridHeader, type HeaderControls } from "./grid-header.tsx";
import {
  HEADER_HEIGHT,
  sheet,
  type EditSheet,
  type RowView,
  type SheetLayout,
} from "@kikstart/filter-grid/ui";
import { ChevronDownIcon, ChevronRightIcon, GripIcon } from "./icons.tsx";
import { useValueFormat, useLocale, useFormat } from "./messages.tsx";
import {
  GridTotals,
  GroupSpacer,
  LeadCells,
  TotalColumnCell,
  TOTAL_ROW_HEIGHT,
  TrailCell,
} from "./grid-totals.tsx";
import {
  RowActionsMenu,
  RowActionsTrigger,
  RowCheck,
  RowOpen,
  SelectionBarContent,
  selectionBarClass,
  SelectAllCheck,
  SelectionCell,
  useKeepOffer,
} from "./row-features.tsx";
import { withData } from "./part-props.ts";
import { rowRail, type RailView } from "@kikstart/filter-grid/ui";
import {
  useGridSelection,
  useRowWindow,
  type GridSelectionBinding,
} from "./use-grid-feed.ts";
import { useLatest } from "./use-latest.ts";
import { LoadingDots } from "./loading-dots.tsx";
import { LayoutFrame } from "./pending-layout.tsx";
import { useStoreValue } from "./use-store-value.ts";
import { useVirtualItems } from "./use-virtual-items.ts";
import {
  columnStyle,
  HEADER_CELL_STYLE,
  readColumnVariable,
  resolveColumnsEnd,
  SELECT_COLUMN_WIDTH,
  STICKY_CELL_STYLE,
  trailCellStyle,
  type LayoutPaint,
} from "./layout-paint.ts";

type SheetHandle = PrimitiveHandle<typeof sheet>;
type RailHandle = PrimitiveHandle<typeof rowRail>;
interface Column extends GridColumn<BaseFieldDef> {
  cell: CellRenderer | null;
}

const ROW_NUMBER_COLUMN_WIDTH = 48;
const SWITCH_FOCUS_FRAMES = 30;
const ACTIONS_COLUMN_WIDTH = 44;
const GROUP_COLUMN_BASE_WIDTH = 200;
const GROUP_COLUMN_LEVEL_WIDTH = 40;

interface GroupStatus {
  key: string;
  depth: number;
  error: string | null;
}

interface GridGroup extends GroupStatus {
  label: string;
  cell: GroupCell | null;
  count: number;
  totals: TotalCell[];
  expanded: boolean;
}

interface GroupCell {
  field: string;
  value: GridValue;
}

interface GroupLabelProps {
  group: GridGroup;
  render: CellRenderer | undefined;
}

function GroupText({ group, render }: GroupLabelProps) {
  if (render) {
    return null;
  }
  return <bdi className="fg-group-label">{group.label}</bdi>;
}

// The cell sits beside the toggle, never inside it, because an application's cell may hold a link or a button.
function GroupCellValue({ group, render }: GroupLabelProps) {
  if (!group.cell || !render) {
    return null;
  }
  const { field, value } = group.cell;
  return (
    <bdi className="fg-group-label" data-group-value={group.key}>
      {render(value, { [field]: value })}
    </bdi>
  );
}

interface GridReorder {
  mode: ReorderMode;
  reason?: string | null;
  error?: string | null;
}

interface GridModel extends RowWindow, Partial<GridSelectionBinding> {
  fields: BaseFieldDef[];
  cells?: GridCells;
  groups?: GroupedRows;
  groupLevels?: number;
  onGroupToggle?: (key: string) => void;
  onGroupLoadMore?: (key: string) => void;
  truncated?: boolean;
  resetKey?: unknown;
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

interface DataGridToolbarProps {
  children: ReactNode;
}

interface DataGridSelectionProps {
  children?: ReactNode;
}

interface DataGridBodyProps {
  children?: ReactNode;
}

interface GridTotalsRowProps {
  totals: TotalCell[];
}

interface ColumnGeometry {
  columns: Column[];
  totalWidth: number | string;
  pinEnd: number | string;
  paint: LayoutPaint | null;
  lead: number;
  groupWidth: number;
  pinStart: number;
  colspan: number;
  openColumn: number;
  layoutKey: string;
}

type GridEntry =
  | { type: "row"; key: string; row: number }
  | { type: "group"; key: string; group: GridGroup }
  | { type: "more"; key: string; group: GroupStatus; more: GroupMore };

interface GroupedRows {
  rows: GridRow[];
  entries: GridEntry[];
  layout: SheetLayout;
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
  openRowId: string | null;
  switchOrder: (row: GridRow) => void;
  update: (change: ColumnUpdate) => void;
  layout: ColumnGeometry;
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
      className="fg-cell fg-select-cell"
      role="gridcell"
      style={{
        ...STICKY_CELL_STYLE,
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

function useHandleProps({ row, reachable }: ReachableProps) {
  const { props, labelOf, keyOf, switchOrder } = useDataGrid();
  const format = useFormat();
  const mode = props.reorder?.mode ?? "ready";
  const switches = mode === "switch";
  return withData(
    {
      type: "button" as const,
      className: "fg-reorder-handle",
      "aria-label": switches
        ? format("reorder-switch")
        : format("reorder-row", { label: labelOf(row) }),
      "aria-disabled": mode === "unavailable" ? true : undefined,
      tabIndex: reachable ? 0 : -1,
      title: switches
        ? format("reorder-switch")
        : (props.reorder?.reason ?? format("reorder-help")),
      style: { touchAction: "none" as const },
      onClick: switches ? () => switchOrder(row) : undefined,
      children: <GripIcon />,
    },
    { "data-reorder-handle": keyOf(row), "data-reorder-mode": mode },
  );
}

interface ReorderHandleProps extends ReachableProps {
  rail: RailHandle;
}

function ReorderHandle({ rail, row, reachable }: ReorderHandleProps) {
  const { keyOf } = useDataGrid();
  const handle = useHandleProps({ row, reachable });
  return usePart(rail, "handle", { value: keyOf(row) }, handle, "button");
}

interface PaintHandleProps extends ReachableProps {
  display: string;
}

function PaintHandle({ display, row, reachable }: PaintHandleProps) {
  const handle = useHandleProps({ row, reachable });
  return <button {...handle} style={{ ...handle.style, display }} />;
}

interface CellHandleProps extends ReachableProps {
  rail: RailHandle;
  column: Column;
  col: number;
}

// Before hydration only the default first column draws the whole handle; any other column a saved layout may put first keeps an empty box of its size, so the static HTML stays small and nothing shifts.
function CellHandle({ rail, column, col, row, reachable }: CellHandleProps) {
  const { layout } = useDataGrid();
  if (!layout.paint) {
    return <ReorderHandle rail={rail} row={row} reachable={reachable} />;
  }
  const display = readColumnVariable(layout.paint, column.field.key, "g");
  if (col !== 0) {
    return (
      <span className="fg-reorder-handle" aria-hidden style={{ display }} />
    );
  }
  return <PaintHandle display={display} row={row} reachable={reachable} />;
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
      className="fg-cell fg-row-number-cell"
      role="gridcell"
      data-row-number={index + 1}
      style={{
        ...STICKY_CELL_STYLE,
        insetInlineStart: layout.lead - ROW_NUMBER_COLUMN_WIDTH,
        width: ROW_NUMBER_COLUMN_WIDTH,
      }}
    >
      <bdi>{formatCount(index + 1, locale)}</bdi>
    </div>
  );
}

const GROUP_COLUMN_STYLE = { ...STICKY_CELL_STYLE, alignItems: "center" };

function GroupLeadCell() {
  const { layout } = useDataGrid();
  return <GroupSpacer lead={layout.lead} width={layout.groupWidth} />;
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
      className="fg-cell fg-actions-cell"
      role="gridcell"
      style={trailCellStyle(ACTIONS_COLUMN_WIDTH)}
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
  const value = getFieldValue(column.field, row);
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

interface CellValueProps extends CellBodyProps {
  col: number;
  reachable: boolean;
  rail: RailHandle | null;
}

function CellValue({ col, reachable, rail, ...body }: CellValueProps) {
  if (!rail) {
    return <CellBody {...body} />;
  }
  return (
    <>
      <CellHandle
        rail={rail}
        column={body.column}
        col={col}
        row={body.row}
        reachable={reachable}
      />
      <div className="fg-cell-value">
        <CellBody {...body} />
      </div>
    </>
  );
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

// Only a drafted cell, the application's own cell or a calculated cell needs the row with drafts laid over it; every other cell keeps the loaded row, so its drawing is reused.
function resolveCellRow(
  column: Column,
  row: GridRow,
  edit: EditRowView | null,
  cellEdit: EditCellView | null,
): GridRow {
  const drafted =
    edit !== null &&
    (Boolean(cellEdit?.mark) ||
      column.cell !== null ||
      isCalculatedField(column.field));
  return drafted ? edit.row : row;
}

interface CellListProps extends RowCellsProps {
  edit: EditRowView | null;
}

function CellList({ view, row, index, columns, edit }: CellListProps) {
  const { layout, rail } = useDataGrid();
  const reachable = view.cells.some((cell) => cell.tabIndex === 0);
  return (
    <>
      <SelectCell row={row} view={view} />
      <RowNumberCell index={index} />
      <GroupLeadCell />
      {columns.map((column, col) => {
        const cell = view.cells[col];
        const cellEdit = edit?.cells[column.field.key] ?? null;
        const handled = rail !== null && (layout.paint !== null || col === 0);
        return (
          <div
            key={column.field.key}
            className="fg-cell"
            role="gridcell"
            data-col={col}
            data-field={column.field.key}
            data-type={column.field.type}
            data-wrap={column.field.wrap ? "" : undefined}
            data-handle={handled ? "" : undefined}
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
            style={columnStyle(
              column,
              {
                pinStart: layout.pinStart,
                zIndex: 1,
                display: handled ? "flex" : "block",
              },
              layout.paint,
            )}
          >
            <CellValue
              col={col}
              reachable={reachable}
              rail={handled ? rail : null}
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
  layout: ColumnGeometry;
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
  const { keyOf, props, menu, openRowId } = useDataGrid();
  const open = openRowId !== null && keyOf(row) === openRowId;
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
        className: "fg-row",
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
      {
        "data-row": index,
        "data-row-id": keyOf(row),
        "data-open-row": open ? "" : undefined,
      },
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
  layout: ColumnGeometry;
}

function rowStyle(start: number, layout: ColumnGeometry) {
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

function toGroupIndent(depth: number): string {
  return `calc(var(--ui-spacing) * ${2 + 6 * depth})`;
}

function GroupChevron({ expanded }: { expanded: boolean }) {
  if (expanded) {
    return <ChevronDownIcon />;
  }
  return (
    <span className="fg-group-chevron">
      <ChevronRightIcon />
    </span>
  );
}

function GroupHeaderRow({ handle, item, start, group, layout }: GroupRowProps) {
  const { props } = useDataGrid();
  const format = useFormat();
  const byKey = new Map(group.totals.map((cell) => [cell.field.key, cell]));
  const render = group.cell ? props.cells?.[group.cell.field] : undefined;
  return (
    <div
      ref={(el) => handle.api.virtual.measure(item, el)}
      className="fg-group-row"
      role="row"
      data-group={group.key}
      data-depth={group.depth}
      data-expanded={group.expanded ? "" : undefined}
      style={rowStyle(start, layout)}
    >
      <LeadCells lead={layout.lead} />
      <div
        className="fg-group-cell"
        role="gridcell"
        data-group-cell={group.key}
        style={{
          ...GROUP_COLUMN_STYLE,
          insetInlineStart: layout.lead,
          width: layout.groupWidth,
          paddingInlineStart: toGroupIndent(group.depth),
        }}
      >
        <Button
          className="fg-group-toggle"
          aria-expanded={group.expanded}
          aria-label={format("group-toggle", { label: group.label })}
          data-group-toggle={group.key}
          onClick={() => props.onGroupToggle?.(group.key)}
        >
          <GroupChevron expanded={group.expanded} />
          <GroupText group={group} render={render} />
        </Button>
        <GroupCellValue group={group} render={render} />
        <bdi className="fg-group-count" data-group-count={group.key}>
          {format("group-count", { count: group.count })}
        </bdi>
      </div>
      {layout.columns.map((column) => (
        <TotalColumnCell
          key={column.field.key}
          column={column}
          cell={byKey.get(column.field.key)}
          pinStart={layout.pinStart}
          labelled={false}
          display="block"
          paint={layout.paint}
        />
      ))}
      <TrailCell width={props.rowActions ? ACTIONS_COLUMN_WIDTH : 0} />
    </div>
  );
}

interface GroupMoreContentProps {
  group: GroupStatus;
  more: GroupMore;
}

function GroupMoreContent({ group, more }: GroupMoreContentProps) {
  const { props } = useDataGrid();
  const format = useFormat();
  if (more === "error") {
    return (
      <bdi className="fg-notice-error" data-group-error={group.key}>
        {group.error}
      </bdi>
    );
  }
  if (more === "loading") {
    return (
      <span data-group-loading={group.key}>
        <LoadingDots label={format("loading")} size="small" />
      </span>
    );
  }
  if (more === "truncated") {
    return (
      <bdi data-group-truncated={group.key}>{format("feed-truncated")}</bdi>
    );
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

interface GroupMoreRowProps extends Omit<GroupRowProps, "group"> {
  group: GroupStatus;
  more: GroupMore;
}

function GroupMoreRow({
  handle,
  item,
  start,
  group,
  more,
  layout,
}: GroupMoreRowProps) {
  return (
    <div
      ref={(el) => handle.api.virtual.measure(item, el)}
      className="fg-group-more"
      role="row"
      data-depth={group.depth}
      style={rowStyle(start, layout)}
    >
      <div
        className="fg-group-cell"
        role="gridcell"
        aria-colspan={layout.colspan}
        style={{
          ...GROUP_CELL_STYLE,
          paddingInlineStart: toGroupIndent(group.depth),
        }}
      >
        <GroupMoreContent group={group} more={more} />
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
        more={entry.more}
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
      className="fg-rows"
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

// A row is keyed by itself, not by `item.key`: the virtualizer refreshes after a commit, so for one commit its keys name the old order and the handle being moved would belong to another row, which ends a keyboard move.
function VirtualRows({ items, size }: VirtualRowsProps) {
  const { rows, handle, layout, keyOf } = useDataGrid();
  return (
    <RowsFrame mounted={items.length} size={size}>
      {items.flatMap((item) => {
        const row = rows[item.index];
        return row
          ? [
              <GridRowPart
                key={`${keyOf(row)}:${layout.layoutKey}`}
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
    return (
      <span data-status="feed">
        <LoadingDots label={format("loading")} size="small" />
      </span>
    );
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
    <bdi className="fg-notice-error" role="alert" data-reorder-error>
      {error}
    </bdi>
  );
}

function SelectAll() {
  const { rows, handle, selection } = useDataGrid();
  return usePart(
    handle,
    "status",
    { id: "select-all" },
    {
      children: (status: SheetStatus) => (
        <SelectAllCheck
          selected={status.selectedCount}
          loaded={rows.length}
          allMatching={selection.allMatching}
          onToggle={handle.api.toggleAll}
        />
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
  const keepOffer = useKeepOffer({
    grouped: entries !== null,
    hasNext: props.hasNext,
    pages: props.pages,
  });
  return (
    <SelectionBarContent
      count={count}
      allMatching={selection.allMatching}
      matchingCount={props.matchingCount}
      canSelectMatching={canSelectMatching({
        grouped: entries !== null,
        hasNext: props.hasNext,
        selected: count,
        loaded: rows.length,
      })}
      loaded={rows.length}
      keepOffer={keepOffer}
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

function GridFrame({ children, rail, keepRow, ...given }: GridFrameProps) {
  const props = { ...given, onRowOpen: useRowOpener(given.onRowOpen) };
  const { resetKey, selectionKey, onSelectionChange } = props;
  const keyOf = (row: GridRow) => readRowKey({ key: props.keyField }, row);
  const rows = props.groups?.rows ?? props.rows;
  const view = useValueFormat();
  const editing = use(GridEditContext);
  const { layout: columnLayout, store, paint } = useColumns();
  const { floors } = useFilterGridState();
  const update = (change: ColumnUpdate) =>
    store.setColumns(change(store.getColumns()));
  const columns: Column[] = columnLayout.map((column) => ({
    ...column,
    cell: props.cells?.[column.field.key] ?? null,
  }));
  const [menu] = useState(() => createMenuController<GridRow>());
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!scroller) {
      return;
    }
    return observeColumnFloors(scroller, (next) => {
      if (!sameJson(next, floors.get())) {
        floors.set(next);
      }
    });
  }, [scroller, floors, resetKey]);
  const allMatching = props.allMatching ?? false;
  const [seenKey, setSeenKey] = useState(resetKey);
  const [seenSelectionKey, setSeenSelectionKey] = useState(selectionKey);
  const [epoch, setEpoch] = useState(0);
  const [selectionEpoch, setSelectionEpoch] = useState(0);
  if (seenKey !== resetKey) {
    setSeenKey(resetKey);
    setEpoch(epoch + 1);
  }
  if (seenSelectionKey !== selectionKey) {
    setSeenSelectionKey(selectionKey);
    setSelectionEpoch(selectionEpoch + 1);
  }
  // Rows are keyed by the mode: a row binds its cells once, and entering or leaving Edit mode draws them through another component.
  const editMode = editing ? "edit" : "read";
  const groupWidth = props.groups
    ? GROUP_COLUMN_BASE_WIDTH +
      GROUP_COLUMN_LEVEL_WIDTH * (props.groupLevels ?? 1)
    : 0;
  const lead =
    SELECT_COLUMN_WIDTH + (props.rowNumbers ? ROW_NUMBER_COLUMN_WIDTH : 0);
  const trail = props.rowActions ? ACTIONS_COLUMN_WIDTH : 0;
  const layout: ColumnGeometry = {
    columns,
    totalWidth: resolveColumnsEnd(
      lead + groupWidth + trail,
      columns,
      "cols",
      paint,
    ),
    pinEnd: resolveColumnsEnd(lead + groupWidth, columns, "pinned", paint),
    paint,
    lead,
    groupWidth,
    pinStart: lead + groupWidth,
    colspan:
      columns.length + (props.rowNumbers ? 2 : 1) + (groupWidth > 0 ? 1 : 0),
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
    format: view,
    layout: props.groups?.layout ?? null,
    keepRow,
    onEndReached: props.onEndReached,
    onSelectedChange: (ids) => onSelectionChange?.(ids, rows.length),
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
    formatRowLabel(props, columns[0]?.field, row, view);

  const entryCount = props.groups?.entries.length ?? rows.length;
  const openRowId = useFollowOpenRow(handle, rows, keyOf);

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
  const isAllMatching = useLatest(props.isAllMatching);
  useEffect(() => {
    if (allMatching && loadedCount > 0 && isAllMatching.current?.()) {
      handle.api.selectAll();
    }
  }, [handle, allMatching, loadedCount, isAllMatching]);

  const switching = useRef<SwitchingRow | null>(null);
  const { loading } = props;
  useEffect(() => {
    const pending = switching.current;
    if (!pending || pending.from === resetKey || loading) {
      return;
    }
    if (props.reorder?.mode !== "ready") {
      switching.current = null;
      return;
    }
    switching.current = null;
    const found = rows.findIndex((row) => keyOf(row) === pending.key);
    const index = found < 0 ? 0 : found;
    const row = rows[index];
    if (row) {
      focusHandle(
        scroller,
        keyOf(row),
        () => handle.api.virtual.scrollToIndex(index),
        SWITCH_FOCUS_FRAMES,
      );
    }
  });

  return (
    <LayoutFrame
      className="fg-grid"
      data-part="grid"
      data-editing={editing ? "" : undefined}
    >
      <DataGridContext
        value={{
          props,
          rows,
          entries: props.groups?.entries ?? null,
          handle,
          rail,
          menu,
          selection: {
            allMatching,
            selectMatching: () => props.onSelectMatching?.(rows.map(keyOf)),
          },
          labelOf,
          keyOf,
          openRowId,
          switchOrder: (row: GridRow) => {
            switching.current = { key: keyOf(row), from: resetKey };
            props.onReorderSwitch?.(row);
          },
          update,
          layout,
          setScroller,
        }}
      >
        {children}
        <GridActionsMenu />
      </DataGridContext>
    </LayoutFrame>
  );
}

function isOpenKey(
  def: BaseGridDef,
  keyOf: (row: GridRow) => string,
  row: GridRow | undefined,
  key: string | null,
): boolean {
  return row !== undefined && normalizeOpenRowKey(def, keyOf(row)) === key;
}

// Returns the open row's key as the rows spell it, so each row compares one string.
function useFollowOpenRow(
  handle: SheetHandle,
  rows: GridRow[],
  keyOf: (row: GridRow) => string,
): string | null {
  const { query, rowPanel } = useFilterGridState();
  const { def } = useFilterGridMeta();
  const openKey = useShownOpenRowKey();
  useEffect(() => {
    if (openKey === null) {
      return;
    }
    // A sheet update that leaves the active row where it was, such as new rows after a filter, keeps the open row.
    let from = handle.instance.get().active?.row;
    return handle.instance.subscribe(() => {
      const active = handle.instance.get().active;
      if (!active || active.row === from) {
        return;
      }
      from = active.row;
      // A panel holding unsaved changes keeps its row while the grid's active row moves on.
      if (rowPanel.get().holding) {
        return;
      }
      const row = rows[active.row];
      if (row && !isOpenKey(def, keyOf, row, query.getOpenRow())) {
        query.setOpenRow(keyOf(row), "replace");
      }
    });
  }, [handle, query, rowPanel, rows, keyOf, openKey, def]);
  useEffect(() => {
    if (openKey === null) {
      return;
    }
    const active = handle.instance.get().active;
    const current = active ? rows[active.row] : undefined;
    if (isOpenKey(def, keyOf, current, openKey)) {
      return;
    }
    const index = rows.findIndex((row) => isOpenKey(def, keyOf, row, openKey));
    if (index >= 0) {
      handle.api.grid.focus(
        { row: index, col: active?.col ?? 0 },
        { reason: "imperative" },
      );
    }
  }, [handle, rows, keyOf, openKey, def]);
  if (openKey === null) {
    return null;
  }
  const open = rows.find((row) => isOpenKey(def, keyOf, row, openKey));
  return open ? keyOf(open) : null;
}

interface SwitchingRow {
  key: string;
  from: unknown;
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
  view: ValueFormat,
): string {
  if (props.rowLabel) {
    return props.rowLabel(row);
  }
  return first
    ? formatValue(first, getFieldValue(first, row), view)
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
  const view = useValueFormat();
  const { rows, onRowReorder } = props;
  const keyOf = (row: GridRow) => readRowKey({ key: props.keyField }, row);
  const ids = rows.map(keyOf);
  const first = props.fields.find((field) => !field.hidden);
  const labelOf = (id: string) => {
    const row = rows.find((item) => keyOf(item) === id);
    return row ? formatRowLabel(props, first, row, view) : undefined;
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

function isSelectionBar(child: ReactNode): boolean {
  return isValidElement(child) && child.type === DataGridSelection;
}

function DataGridToolbar({ children }: DataGridToolbarProps) {
  const parts = Children.toArray(children);
  return (
    <SelectionCell part="grid-top">
      <div className="fg-grid-toolbar">
        {parts.filter((child) => !isSelectionBar(child))}
      </div>
      {parts.filter(isSelectionBar)}
    </SelectionCell>
  );
}

function DataGridStatus() {
  const { props, rows, handle } = useDataGrid();
  return usePart(
    handle,
    "status",
    {},
    withData(
      {
        className: "fg-status",
        children: (status: SheetStatus) => (
          <>
            <span className="fg-status-feed">
              <LoadedStatus
                rows={rows}
                loading={props.loading}
                pages={props.pages}
                error={props.error}
              />
              <FeedError
                rows={rows}
                error={props.error}
                onRetry={props.onRetry}
              />
              <FeedProgress />
              <ReorderError />
            </span>
            <span
              data-status="selected"
              data-value={status.selectedCount}
              hidden
            />
            <span data-status="active" data-value={status.active} hidden />
            <span data-status="range" data-value={status.range} hidden />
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

function RowNumberHeaderCell() {
  const { props, layout } = useDataGrid();
  const format = useFormat();
  if (!props.rowNumbers) {
    return null;
  }
  return (
    <div
      className="fg-header-cell fg-row-number-cell"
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

function GroupHeaderCell() {
  const { layout } = useDataGrid();
  const format = useFormat();
  if (layout.groupWidth === 0) {
    return null;
  }
  return (
    <div
      className="fg-header-cell fg-group-header-cell"
      role="columnheader"
      data-group-header=""
      style={{
        ...GROUP_COLUMN_STYLE,
        zIndex: 3,
        insetInlineStart: layout.lead,
        width: layout.groupWidth,
      }}
    >
      <bdi>{format("group-column")}</bdi>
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
      className="fg-header-cell fg-actions-cell"
      role="columnheader"
      aria-label={format("row-actions-column")}
      style={trailCellStyle(ACTIONS_COLUMN_WIDTH, HEADER_CELL_STYLE)}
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
      groupWidth={layout.groupWidth}
      trail={props.rowActions ? ACTIONS_COLUMN_WIDTH : 0}
      totalWidth={layout.totalWidth}
      paint={layout.paint}
    />
  );
}

function DataGridBody({ children }: DataGridBodyProps) {
  const { handle, update, layout, setScroller } = useDataGrid();
  const editing = use(GridEditContext);
  const [tooltip] = useState(createCellTooltip);
  const patch = (key: string, change: Partial<ColumnState>) =>
    update((current) => patchColumn(current, key, change));
  const controls: HeaderControls = {
    ...useHeaderQueryControls(),
    readOnly: editing?.readOnly,
    onPin: (key, pinned) => patch(key, { pinned }),
    onHide: (key) => patch(key, { visible: false }),
    onResize: (key, width) => {
      const column = layout.columns.find((item) => item.field.key === key);
      patch(key, {
        width: Math.max(clampWidth(width), column?.minWidth ?? 0),
      });
    },
    onReorder: (keys) => update((current) => reorderColumns(current, keys)),
  };
  return usePart(
    handle,
    "root",
    {},
    withData(
      {
        ref: setScroller,
        className: "fg-grid-scroller",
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
          scrollPaddingInlineStart: layout.pinEnd,
          scrollPaddingBottom: children ? TOTAL_ROW_HEIGHT : undefined,
        },
        children: (
          <>
            <GridHeader
              columns={layout.columns}
              controls={controls}
              totalWidth={layout.totalWidth}
              pinStart={layout.pinStart}
              paint={layout.paint}
              selectAll={<SelectAll />}
              leading={
                <>
                  <RowNumberHeaderCell />
                  <GroupHeaderCell />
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
        <ColumnsMenu />
        <DataGridSelection />
      </DataGridToolbar>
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

function useHeaderQueryControls() {
  const { def } = useFilterGridMeta();
  const query = useQueryState();
  const availability = useAvailability();
  const { dispatch } = useFilterGridActions();
  const sortable = listSortableKeys(def);
  const sortReasons = useSortReasons(sortable);
  const lock = useEditLock();
  return {
    sorts: query.sort,
    sortableFields: availability.sorts.filter((key) => sortable.has(key)),
    addableSortFields: availability.thenBy.filter((key) => sortable.has(key)),
    sortReasons,
    onSortChange: (field: string, direction: SortDirection) =>
      dispatch({ type: "setSort", field, direction }),
    onSortAdd: (field: string, direction: SortDirection) =>
      dispatch({ type: "addSort", field, direction }),
    onSortRemove: (field: string) => dispatch({ type: "removeSort", field }),
    onSortPress: (field: string) =>
      dispatch(planHeaderSortPress(def, query.sort, field)),
    filters: useOfferedFilters(),
    activeFilters: listFilteredFields(query),
    filterClearReason: lock ?? undefined,
    onFilterClear: (field: string) => dispatch({ type: "removeFilter", field }),
    groupFields: availability.groups,
    onGroup: (field: string) => dispatch({ type: "setGroup", field }),
  };
}

function FlatRoot({ children, ...host }: DataGridRootProps) {
  const { def } = useFilterGridMeta();
  const rowWindow = useRowWindow();
  const selection = useGridSelection();
  const reorder = useGridReorder();
  return (
    <GridModelRoot
      {...host}
      fields={def.fields}
      keyField={resolveKeyField(def)}
      {...rowWindow}
      {...selection}
      {...reorder}
    >
      {children}
    </GridModelRoot>
  );
}

function formatGroupLabel(
  format: Format,
  field: BaseFieldDef | null,
  header: GroupHeader,
  view: ValueFormat,
): string {
  if (field?.nullable && header.value === BLANK_GROUP) {
    return format("blank-value");
  }
  if (header.label !== null) {
    return header.label;
  }
  return field ? formatCell(format, field, header.value, view) : header.value;
}

interface GroupFormat {
  format: Format;
  formatGridProblem: (problem: Problem) => string;
  fields: (BaseFieldDef | null)[];
  totals: BaseFieldDef[];
  view: ValueFormat;
}

function toGroupStatus(group: GroupNode, context: GroupFormat): GroupStatus {
  const { error } = group;
  return {
    key: group.key,
    depth: group.path.length - 1,
    error: error ? context.formatGridProblem(error) : null,
  };
}

function listGroupTotals(
  header: GroupHeader,
  fields: BaseFieldDef[],
): TotalCell[] {
  const { sums } = header;
  if (!sums) {
    return [];
  }
  return fields.map((field) => ({
    field,
    value: { sum: sums[field.key] ?? 0 },
  }));
}

function toGroupCell(
  field: BaseFieldDef | null,
  header: GroupHeader,
): GroupCell | null {
  if (
    !field ||
    header.label !== null ||
    (field.nullable && header.value === BLANK_GROUP)
  ) {
    return null;
  }
  return { field: field.key, value: toWireValue(field, header.value) };
}

function toGridGroup(group: GroupNode, context: GroupFormat): GridGroup {
  const { format, view } = context;
  const status = toGroupStatus(group, context);
  const field = context.fields[status.depth] ?? null;
  return {
    ...status,
    label: formatGroupLabel(format, field, group.header, view),
    cell: toGroupCell(field, group.header),
    count: group.header.count,
    totals: listGroupTotals(group.header, context.totals),
    expanded: group.expanded,
  };
}

function toGroupedRows(layout: GroupLayout, context: GroupFormat): GroupedRows {
  const entries = layout.entries.map((entry): GridEntry => {
    if (entry.type === "row") {
      return entry;
    }
    if (entry.type === "more") {
      return { ...entry, group: toGroupStatus(entry.group, context) };
    }
    return { ...entry, group: toGridGroup(entry.group, context) };
  });
  return {
    rows: layout.rows,
    entries,
    layout: {
      keys: entries.map((entry) => entry.key),
      rowItems: layout.rowEntries,
    },
  };
}

interface GroupedRootProps extends DataGridRootProps {
  store: GroupStore;
}

function GroupedRoot({ store, children, ...host }: GroupedRootProps) {
  const state = useStoreValue(store.subscribe, store.getState);
  return (
    <GroupedModel
      {...host}
      state={state}
      resetKey={store}
      onGroupToggle={store.toggle}
      onGroupLoadMore={store.loadMore}
    >
      {children}
    </GroupedModel>
  );
}

export interface GroupedModelProps extends DataGridRootProps {
  state: GroupStoreState;
  resetKey: unknown;
  onGroupToggle: (key: string) => void;
  onGroupLoadMore: (key: string) => void;
}

export function GroupedModel({
  state,
  resetKey,
  onGroupToggle,
  onGroupLoadMore,
  children,
  ...host
}: GroupedModelProps) {
  const { def } = useFilterGridMeta();
  const query = useQueryState();
  const format = useFormat();
  const formatGridProblem = useFormatGridProblem();
  const view = useValueFormat();
  const { onSelectionChange, selectionKey } = useGridSelection();
  const context: GroupFormat = {
    format,
    formatGridProblem,
    fields: query.group.map((key) => getField(def, key)),
    totals: listTotalFields(def),
    view,
  };
  const layout = toGroupLayout(state.groups, def);
  return (
    <GridModelRoot
      {...host}
      fields={def.fields}
      keyField={resolveKeyField(def)}
      onSelectionChange={onSelectionChange}
      selectionKey={selectionKey}
      rows={[]}
      hasNext={false}
      onEndReached={ignoreEnd}
      loading={state.status === "loading"}
      pages={state.loaded ? undefined : 0}
      error={state.error ? formatGridProblem(state.error) : null}
      truncated={state.truncated}
      resetKey={resetKey}
      groups={toGroupedRows(layout, context)}
      groupLevels={query.group.length}
      onGroupToggle={onGroupToggle}
      onGroupLoadMore={onGroupLoadMore}
    >
      {children}
    </GridModelRoot>
  );
}

function DataGridRoot({ children, ...host }: DataGridRootProps) {
  const { groups } = useFilterGridState();
  const entry = useStoreValue(groups.subscribe, groups.read);
  if (!entry) {
    return <FlatRoot {...host}>{children}</FlatRoot>;
  }
  return (
    <GroupedRoot key={entry.key} store={entry.store} {...host}>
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
  ColumnsMenu,
  Selection: DataGridSelection,
  Body: DataGridBodyWithTotals,
  Totals: DataGridTotals,
});
