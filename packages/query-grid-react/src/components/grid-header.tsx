"use client";

import {
  bindDrag,
  createReorder,
  createRovingFocus,
  definePrimitive,
  dragThreshold,
  isRTL,
  type ReorderDraft,
} from "@ui-sdk/core";
import { Button } from "@ui-sdk/react/button";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover";
import { usePart, usePrimitive } from "@ui-sdk/react/primitive";
import {
  useEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

import type {
  BaseFieldDef,
  SortDirection,
  SortState,
} from "@kikstart/query-grid";

import {
  beginResize,
  cancelResize,
  COLUMN_MAX_WIDTH,
  COLUMN_MIN_WIDTH,
  resizeWidth,
  stepWidth,
  type GridColumn,
  type ResizeSession,
} from "./column-state.ts";
import { HEADER_HEIGHT } from "./grid-primitive.ts";
import {
  ArrowDownIcon,
  ArrowUpDownIcon,
  ArrowUpIcon,
  FilterIcon,
} from "./icons.tsx";
import { useMessages } from "./messages.tsx";
import { withData } from "./part-props.ts";

export const SELECT_COLUMN_WIDTH = 40;

export interface HeaderControls {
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
  onResize: (key: string, width: number) => void;
  onReorder: (keys: string[]) => void;
}

interface HeaderOptions {
  order: string[];
  onOrderChange?: (order: string[]) => void;
}

interface HeaderState {
  value: string[];
  moving: ReorderDraft | null;
  stop: string | null;
}

const headerRow = definePrimitive({
  name: "query-grid-header",
  options: { order: "list", onOrderChange: "callback" },
  state: (options: HeaderOptions): HeaderState => ({
    value: options.order,
    moving: null,
    stop: null,
  }),
  api: (context) => {
    const roving = createRovingFocus(context, {
      slot: "column",
      key: "stop",
      orientation: () => "horizontal",
    });
    const reorder = createReorder(context, {
      slot: "column",
      key: "value",
      draft: "moving",
      set: (value) => {
        context.store.set({ value });
        context.options().onOrderChange?.(value);
        return true;
      },
      orientation: () => "horizontal",
    });
    context.onOptions((options) => {
      const { value, moving } = context.store.get();
      const same =
        options.order.length === value.length &&
        options.order.every((key, index) => key === value[index]);
      if (!moving && !same) {
        context.store.set({ value: options.order });
      }
    });
    return { roving, reorder };
  },
  slots: (slot) => ({
    root: slot<object, { order: string[] }>({
      state: (state, { api }) => ({ order: api.reorder.order(state) }),
    }),
    column: slot<{ value: string }>({
      props: { value: "string" },
      role: "columnheader",
      attrs: (state, { key, props, api }) => ({
        tabindex: api.roving.tabIndex(state, { key, props }),
        "data-dragging": api.reorder.dragging(state, key) ? "" : undefined,
        "data-moving": api.reorder.moving(state, key) ? "" : undefined,
      }),
      on: {
        keydown: (event, { el, api, key }) => {
          if (!el || event.target !== el) {
            return;
          }
          if (!api.reorder.keydown(event, key)) {
            api.roving.keydown(event, el);
          }
        },
        pointerdown: (event, { api, key }) => {
          const onControl =
            event.target instanceof Element &&
            event.target.closest("[data-no-drag]") !== null;
          if (!onControl) {
            api.reorder.pointerdown(event, key);
          }
        },
      },
      bind: (el, part) => {
        const reveal = () => {
          const moving = part.store.get().moving;
          if (moving && !moving.pointer && moving.key === part.key) {
            requestAnimationFrame(() =>
              el.scrollIntoView({ block: "nearest", inline: "center" }),
            );
          }
        };
        const cleanups = [
          part.api.roving.bind(el, part),
          part.api.reorder.bind(el, part),
          part.store.subscribe(reveal),
        ];
        return () => cleanups.forEach((cleanup) => cleanup());
      },
    }),
  }),
});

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

function flip(direction: SortDirection | null): SortDirection {
  return direction === "desc" ? "asc" : "desc";
}

function listHeaderSorts(controls: HeaderControls): SortState[] {
  if (controls.sorts) {
    return controls.sorts;
  }
  return controls.sort ? [controls.sort] : [];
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

// A further sort column cycles with Shift: added the way the first runs, then turned, then removed.
function pressNextSort(
  controls: HeaderControls,
  sorts: SortState[],
  field: string,
): void {
  const [first, ...thenBy] = sorts;
  const known = thenBy.find((sort) => sort.field === field);
  if (known && first && known.direction !== first.direction) {
    controls.onSortRemove?.(field);
    return;
  }
  const direction = sorts.find((sort) => sort.field === field)?.direction;
  controls.onSortAdd?.(
    field,
    direction ? flip(direction) : (first?.direction ?? "asc"),
  );
}

// A held sort disables only its arrow, so the label keeps its look and the column still reads as one that can be dragged.
function HeldSort({ field, controls }: HeaderPartProps) {
  const messages = useMessages();
  const sorts = listHeaderSorts(controls);
  const position = sorts.findIndex((sort) => sort.field === field.key);
  const direction = sorts[position]?.direction ?? null;
  return (
    <>
      <span className="qg-header-label">{field.label}</span>
      <Button
        className="qg-header-sort qg-header-sort-held"
        data-header-sort={field.key}
        data-sorted={direction ?? undefined}
        data-sort-position={position >= 0 ? position + 1 : undefined}
        aria-label={messages.sortByField({ label: field.label })}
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
  const messages = useMessages();
  const { onSortChange } = controls;
  const sorts = listHeaderSorts(controls);
  const position = sorts.findIndex((sort) => sort.field === field.key);
  const direction = sorts[position]?.direction ?? null;
  const sortable = controls.sortableFields?.includes(field.key) === true;
  const addable =
    controls.onSortAdd !== undefined &&
    (position >= 0 || controls.addableSortFields?.includes(field.key) === true);
  const reason = controls.sortReasons?.[field.key];
  const enabled = sortable || addable;
  if (!onSortChange || (!enabled && reason === undefined)) {
    return <span className="qg-header-label">{field.label}</span>;
  }
  const label = { label: field.label };
  if (!enabled) {
    return <HeldSort field={field} controls={controls} />;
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
          ? messages.sortPosition({ ...label, position: position + 1 })
          : messages.sortByField(label)
      }
      onClick={(event) => {
        if (addable && (event.shiftKey || !sortable)) {
          pressNextSort(controls, sorts, field.key);
          return;
        }
        onSortChange(field.key, flip(direction));
      }}
    >
      <span className="qg-header-label">{field.label}</span>
      <SortIcon direction={direction} />
      <SortPosition position={position} count={sorts.length} />
    </Button>
  );
}

function HeaderFilter({ field, controls }: HeaderPartProps) {
  const messages = useMessages();
  const filter = controls.filters?.[field.key];
  if (!filter) {
    return null;
  }
  const active = controls.activeFilters?.includes(field.key) === true;
  const label = messages.filterField({ label: field.label });
  return (
    <span data-no-drag data-header-filter={field.key}>
      <Popover>
        <PopoverTrigger
          className="qg-header-filter"
          aria-label={label}
          data-active={active ? "" : undefined}
        >
          <FilterIcon />
        </PopoverTrigger>
        <PopoverContent className="qg-popover-filter" align="start">
          <PopoverTitle>{label}</PopoverTitle>
          {filter}
        </PopoverContent>
      </Popover>
    </span>
  );
}

interface HeaderCellProps {
  column: GridColumn;
  controls: HeaderControls;
}

function ResizeHandle({ column, controls }: HeaderCellProps) {
  const messages = useMessages();
  const resize = controls.onResize;
  const stop = useRef<(() => void) | null>(null);
  const keys = useRef<ResizeSession | null>(null);
  const key = column.field.key;
  useEffect(() => () => stop.current?.(), []);
  const startDrag = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (event.button !== 0) {
      return;
    }
    const session = beginResize(key, column.width);
    const originX = event.clientX;
    const rtl = isRTL(event.currentTarget);
    stop.current?.();
    stop.current = bindDrag(event.currentTarget, event.nativeEvent, {
      threshold: dragThreshold,
      cancelOnEscape: true,
      onMove: ({ x }) => resize(key, resizeWidth(session, x - originX, rtl)),
      onEnd: (_event, canceled) => {
        if (canceled) {
          resize(key, cancelResize(session));
        }
      },
    });
  };
  const stepByKey = (event: ReactKeyboardEvent<HTMLSpanElement>) => {
    if (event.key === "Escape" && keys.current) {
      resize(key, cancelResize(keys.current));
      keys.current = null;
      return;
    }
    const next = stepWidth(
      column.width,
      event.key,
      event.shiftKey,
      isRTL(event.currentTarget),
    );
    if (next === column.width) {
      return;
    }
    event.preventDefault();
    keys.current ??= beginResize(key, column.width);
    resize(key, next);
  };
  return (
    <span
      className="qg-resize-handle"
      data-no-drag
      data-resize={key}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={messages.resizeColumn({ label: column.field.label })}
      aria-valuenow={column.width}
      aria-valuemin={COLUMN_MIN_WIDTH}
      aria-valuemax={COLUMN_MAX_WIDTH}
      style={{ touchAction: "none" }}
      onPointerDown={startDrag}
      onKeyDown={stepByKey}
      onBlur={() => {
        keys.current = null;
      }}
    />
  );
}

function HeaderCellContent({ column, controls }: HeaderCellProps) {
  return (
    <>
      <HeaderLabel field={column.field} controls={controls} />
      <HeaderFilter field={column.field} controls={controls} />
      <ResizeHandle column={column} controls={controls} />
    </>
  );
}

function cellStyle(column: GridColumn): CSSProperties {
  return {
    position: "relative",
    display: "flex",
    flexShrink: 0,
    boxSizing: "border-box",
    width: column.width,
  };
}

interface PinnedHeaderCellProps extends HeaderCellProps {
  lead: number;
}

function PinnedHeaderCell({ column, controls, lead }: PinnedHeaderCellProps) {
  return (
    <div
      className="qg-header-cell"
      role="columnheader"
      data-header={column.field.key}
      data-pinned=""
      style={{
        ...cellStyle(column),
        position: "sticky",
        zIndex: 3,
        insetInlineStart: lead + column.start,
      }}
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
          ...cellStyle(column),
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

interface GridHeaderProps {
  columns: GridColumn[];
  controls: HeaderControls;
  totalWidth: number;
  lead: number;
  selectAll: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
}

export function GridHeader({
  columns,
  controls,
  totalWidth,
  lead,
  selectAll,
  leading,
  trailing,
}: GridHeaderProps) {
  const pinned = columns.filter((column) => column.pinned);
  const center = columns.filter((column) => !column.pinned);
  return (
    <div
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
      {pinned.map((column) => (
        <PinnedHeaderCell
          key={column.field.key}
          column={column}
          controls={controls}
          lead={lead}
        />
      ))}
      <ReorderHeaders columns={center} controls={controls} />
      {trailing}
    </div>
  );
}
