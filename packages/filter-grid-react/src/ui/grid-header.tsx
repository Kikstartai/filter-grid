"use client";

import { Button } from "@ui-sdk/react/button";
import { usePart, usePrimitive } from "@ui-sdk/react/primitive";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import type { BaseFieldDef, SortDirection } from "@kikstart/filter-grid";

import { COLUMN_MAX_WIDTH, type GridColumn } from "@kikstart/filter-grid";
import {
  createColumnResizer,
  HEADER_HEIGHT,
  headerRow,
} from "@kikstart/filter-grid/ui";
import {
  createHeaderMenus,
  HeaderFilterButton,
  HeaderMenu,
  HeaderMenuButton,
  HeaderMenusContext,
} from "./header-menu.tsx";
import {
  listHeaderSorts,
  pressNextSort,
  type HeaderControls,
} from "./header-sorts.ts";
import {
  ArrowDownIcon,
  ArrowUpDownIcon,
  ArrowUpIcon,
  LockIcon,
} from "./icons.tsx";
import { useFormat } from "./messages.tsx";
import { columnStyle, type LayoutPaint } from "./layout-paint.ts";
import { withData } from "./part-props.ts";
import { useLatest } from "./use-latest.ts";

export type { HeaderControls } from "./header-sorts.ts";

export const SELECT_COLUMN_WIDTH = 40;

function SortIcon({ direction }: { direction: SortDirection | null }) {
  if (direction === "asc") {
    return <ArrowUpIcon />;
  }
  if (direction === "desc") {
    return <ArrowDownIcon />;
  }
  return <ArrowUpDownIcon />;
}

interface HeaderPartProps {
  field: BaseFieldDef;
  controls: HeaderControls;
}

interface SortPositionProps {
  position: number;
  count: number;
}

function SortPosition({ position, count }: SortPositionProps) {
  if (position < 0 || count < 2) {
    return null;
  }
  return (
    <bdi className="qg-header-sort-position" aria-hidden="true">
      {position + 1}
    </bdi>
  );
}

// An unavailable sort disables only its arrow, so the label keeps its look and the column still reads as one that can be dragged.
function UnavailableSort({ field, controls }: HeaderPartProps) {
  const format = useFormat();
  const sorts = listHeaderSorts(controls);
  const position = sorts.findIndex((sort) => sort.field === field.key);
  const direction = sorts[position]?.direction ?? null;
  return (
    <>
      <span className="qg-header-label">{field.label}</span>
      <Button
        className="qg-header-sort qg-header-sort-unavailable"
        data-header-sort={field.key}
        data-sorted={direction ?? undefined}
        data-sort-position={position >= 0 ? position + 1 : undefined}
        aria-label={format("sort-by-field", { label: field.label })}
        title={controls.sortReasons?.[field.key]}
        disabled
        focusableWhenDisabled
      >
        <SortIcon direction={direction} />
        <SortPosition position={position} count={sorts.length} />
      </Button>
    </>
  );
}

function HeaderLabel({ field, controls }: HeaderPartProps) {
  const format = useFormat();
  const { onSortPress } = controls;
  const sorts = listHeaderSorts(controls);
  const position = sorts.findIndex((sort) => sort.field === field.key);
  const direction = sorts[position]?.direction ?? null;
  const sortable = controls.sortableFields?.includes(field.key) === true;
  const addable =
    controls.onSortAdd !== undefined &&
    (position >= 0 || controls.addableSortFields?.includes(field.key) === true);
  const reason = controls.sortReasons?.[field.key];
  const enabled = sortable || addable;
  if (!onSortPress || (!enabled && reason === undefined)) {
    return <span className="qg-header-label">{field.label}</span>;
  }
  const label = { label: field.label };
  if (!enabled) {
    return <UnavailableSort field={field} controls={controls} />;
  }
  return (
    <Button
      className="qg-header-sort"
      data-no-drag
      data-header-sort={field.key}
      data-sorted={direction ?? undefined}
      data-sort-position={position >= 0 ? position + 1 : undefined}
      aria-label={
        position > 0
          ? format("sort-position", { ...label, position: position + 1 })
          : format("sort-by-field", label)
      }
      onClick={(event) => {
        if (addable && (event.shiftKey || !sortable)) {
          pressNextSort(controls, sorts, field.key);
          return;
        }
        onSortPress(field.key);
      }}
    >
      <span className="qg-header-label">{field.label}</span>
      <SortIcon direction={direction} />
      <SortPosition position={position} count={sorts.length} />
    </Button>
  );
}

interface HeaderCellProps {
  column: GridColumn;
  controls: HeaderControls;
}

function ResizeHandle({ column, controls }: HeaderCellProps) {
  const format = useFormat();
  const latest = useLatest(controls.onResize);
  const [resizer] = useState(() =>
    createColumnResizer((key, width) => latest.current(key, width)),
  );
  const key = column.field.key;
  const resized = { key, width: column.width };
  useEffect(() => resizer.stop, [resizer]);
  return (
    <span
      className="qg-resize-handle"
      data-no-drag
      data-resize={key}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={format("resize-column", { label: column.field.label })}
      aria-valuenow={column.width}
      aria-valuemin={column.minWidth}
      aria-valuemax={COLUMN_MAX_WIDTH}
      style={{ touchAction: "none" }}
      onPointerDown={(event) =>
        resizer.pointerdown(event.currentTarget, event.nativeEvent, resized)
      }
      onKeyDown={(event) =>
        resizer.keydown(event.currentTarget, event.nativeEvent, resized)
      }
      onBlur={resizer.blur}
    />
  );
}

export interface LockMarkProps {
  reason: string;
  "data-header-lock"?: string;
  "data-panel-lock"?: string;
}

export function LockMark({ reason, ...data }: LockMarkProps) {
  const format = useFormat();
  return (
    <span
      className="qg-header-lock"
      role="img"
      aria-label={format("edit-locked")}
      title={reason}
      {...data}
    >
      <LockIcon />
    </span>
  );
}

function HeaderLock({ field, controls }: HeaderPartProps) {
  const reason = controls.readOnly?.[field.key];
  if (reason === undefined) {
    return null;
  }
  return <LockMark reason={reason} data-header-lock={field.key} />;
}

function HeaderCellContent({ column, controls }: HeaderCellProps) {
  return (
    <>
      <HeaderLabel field={column.field} controls={controls} />
      <HeaderLock field={column.field} controls={controls} />
      <HeaderFilterButton column={column} controls={controls} />
      <HeaderMenuButton column={column} controls={controls} />
      <ResizeHandle column={column} controls={controls} />
    </>
  );
}

function cellStyle(
  column: GridColumn,
  lead: number,
  paint: LayoutPaint | null,
): CSSProperties {
  const placed = columnStyle(
    column,
    { pinStart: lead, zIndex: 3, display: "flex" },
    paint,
  );
  return {
    display: "flex",
    flexShrink: 0,
    boxSizing: "border-box",
    ...placed,
    position: placed.position ?? "relative",
  };
}

interface PlainHeaderCellProps extends HeaderCellProps {
  lead: number;
  paint: LayoutPaint | null;
}

function PlainHeaderCell({
  column,
  controls,
  lead,
  paint,
}: PlainHeaderCellProps) {
  return (
    <div
      className="qg-header-cell"
      role="columnheader"
      data-header={column.field.key}
      data-pinned={column.pinned ? "" : undefined}
      style={cellStyle(column, lead, paint)}
    >
      <HeaderCellContent column={column} controls={controls} />
    </div>
  );
}

function ReorderHeaderCell({ column, controls }: HeaderCellProps) {
  return usePart(
    headerRow,
    "column",
    { value: column.field.key },
    withData(
      {
        className: "qg-header-cell qg-header-cell-movable",
        style: {
          ...cellStyle(column, 0, null),
          transform: "translateX(var(--drag-x, 0px))",
        },
        children: <HeaderCellContent column={column} controls={controls} />,
      },
      { "data-header": column.field.key },
    ),
    "div",
  );
}

interface ReorderHeadersProps {
  columns: GridColumn[];
  controls: HeaderControls;
}

function ReorderHeaders({ columns, controls }: ReorderHeadersProps) {
  const handle = usePrimitive(headerRow, {
    order: columns.map((column) => column.field.key),
    onOrderChange: controls.onReorder,
  });
  return usePart(
    handle,
    "root",
    {},
    withData(
      {
        style: { display: "flex" },
        children: (state: { order: string[] }) =>
          state.order.flatMap((key) => {
            const column = columns.find((item) => item.field.key === key);
            return column
              ? [
                  <ReorderHeaderCell
                    key={key}
                    column={column}
                    controls={controls}
                  />,
                ]
              : [];
          }),
      },
      { "data-part": "grid-header-reorder" },
    ),
    "div",
  );
}

interface HeaderColumnsProps extends ReorderHeadersProps {
  lead: number;
  paint: LayoutPaint | null;
}

// While the page hydrates every column is one plain cell in the header row, placed by the layout script's variables; the pinned cells and the reorder row follow.
function HeaderColumns({ columns, controls, lead, paint }: HeaderColumnsProps) {
  const plain = paint ? columns : columns.filter((column) => column.pinned);
  return (
    <>
      {plain.map((column) => (
        <PlainHeaderCell
          key={column.field.key}
          column={column}
          controls={controls}
          lead={lead}
          paint={paint}
        />
      ))}
      <LiveReorderHeaders columns={columns} controls={controls} paint={paint} />
    </>
  );
}

interface LiveReorderHeadersProps {
  columns: GridColumn[];
  controls: HeaderControls;
  paint: LayoutPaint | null;
}

function LiveReorderHeaders({
  columns,
  controls,
  paint,
}: LiveReorderHeadersProps) {
  if (paint) {
    return null;
  }
  return (
    <ReorderHeaders
      columns={columns.filter((column) => !column.pinned)}
      controls={controls}
    />
  );
}

interface GridHeaderProps {
  columns: GridColumn[];
  controls: HeaderControls;
  totalWidth: number | string;
  lead: number;
  paint: LayoutPaint | null;
  selectAll: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
}

export function GridHeader({
  columns,
  controls,
  totalWidth,
  lead,
  paint,
  selectAll,
  leading,
  trailing,
}: GridHeaderProps) {
  const [menus] = useState(createHeaderMenus);
  const row = useRef<HTMLDivElement>(null);
  return (
    <HeaderMenusContext value={menus}>
      <div
        ref={row}
        className="qg-header-row"
        role="row"
        data-part="grid-header"
        style={{
          position: "sticky",
          top: 0,
          zIndex: 4,
          display: "flex",
          flexShrink: 0,
          height: HEADER_HEIGHT,
          width: totalWidth,
        }}
      >
        <div
          className="qg-header-cell qg-select-cell"
          role="columnheader"
          style={{
            position: "sticky",
            insetInlineStart: 0,
            zIndex: 3,
            display: "flex",
            flexShrink: 0,
            boxSizing: "border-box",
            width: SELECT_COLUMN_WIDTH,
          }}
        >
          {selectAll}
        </div>
        {leading}
        <HeaderColumns
          columns={columns}
          controls={controls}
          lead={lead}
          paint={paint}
        />
        {trailing}
      </div>
      <HeaderMenu
        menus={menus}
        columns={columns}
        controls={controls}
        getAnchor={(key) =>
          row.current?.querySelector(`[data-header="${CSS.escape(key)}"]`) ??
          null
        }
      />
    </HeaderMenusContext>
  );
}
