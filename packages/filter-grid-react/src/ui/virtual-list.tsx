"use client";

import {
  createListVirtualizer,
  fitCardColumns,
  resolveCardColumns,
  rowPicker,
  type ListVirtualizer,
  type RowCommand,
} from "@kikstart/filter-grid/ui";
import { createMenuController } from "@ui-sdk/react/menu";
import {
  usePart,
  usePrimitive,
  type PrimitiveHandle,
} from "@ui-sdk/react/primitive";
import { useEffect, useRef, useState, type ReactNode } from "react";

import {
  readRowKey,
  resolveKeyField,
  type BaseFieldDef,
  type GridRow,
} from "@kikstart/filter-grid";

import {
  useFilterGridMeta,
  useFilterGridState,
} from "../provider/filter-grid-context.tsx";
import { useIsOpenRow, useRowOpener } from "../provider/filter-grid-hooks.ts";
import {
  FeedError,
  FeedNotice,
  isWindowBlank,
  LoadedStatus,
} from "./feed-notice.tsx";
import { useValueFormat } from "./messages.tsx";
import { withData } from "./part-props.ts";
import { LayoutFrame } from "./pending-layout.tsx";
import {
  createCardFeatures,
  RowActionsMenu,
  runCardCommand,
  type CardFeatures,
  type RowFeatureProps,
} from "./row-features.tsx";
import {
  SelectAll,
  SelectionBar,
  SelectionCell,
  type RowSelectionProps,
} from "./row-selection.tsx";
import { useRowWindow } from "./use-grid-feed.ts";
import { useLatest } from "./use-latest.ts";
import { useVirtualItems } from "./use-virtual-items.ts";

type PickerHandle = PrimitiveHandle<typeof rowPicker>;

type ListName = "cards" | "list";

export interface ListItem {
  id: string;
  row: GridRow;
  features: CardFeatures;
}

interface ListDrawing {
  name: ListName;
  draw: (item: ListItem) => ReactNode;
}

interface ListSlotProps extends ListItem, ListDrawing {
  picker: PickerHandle;
  index: number;
}

function ListSlot({ name, draw, picker, index, ...item }: ListSlotProps) {
  const { id, row, features } = item;
  const open = useIsOpenRow(id);
  return usePart(
    picker,
    "card",
    { value: id },
    withData(
      {
        className: `fg-${name}-slot`,
        "aria-label": features.labelOf(row),
        children: draw(item),
      },
      {
        "data-card": id,
        "data-index": index,
        "data-open-row": open ? "" : undefined,
      },
    ),
    "article",
  );
}

interface ListLineProps extends ListDrawing {
  picker: PickerHandle;
  virtual: ListVirtualizer;
  line: number;
  start: number;
  columns: number;
  rows: GridRow[];
  keyField?: string;
  features: CardFeatures;
}

function readLineKey(
  rows: GridRow[],
  line: number,
  columns: number,
  keyField: string | undefined,
): string {
  const row = rows[line * columns];
  return row ? readRowKey({ key: keyField }, row) : String(line);
}

function ListLine(props: ListLineProps) {
  const { virtual, name, line, start, columns, keyField } = props;
  const first = line * columns;
  const rows = props.rows.slice(first, first + columns);
  return (
    <div
      // The ref reads the column count, so a line kept across a column change is measured again under the virtualizer's new key.
      ref={(el) => (columns > 0 ? virtual.measure(line, el) : undefined)}
      className={`fg-${name}-line`}
      data-line={line}
      style={{
        position: "absolute",
        top: 0,
        insetInlineStart: 0,
        width: "100%",
        transform: `translateY(${start}px)`,
        display: "grid",
        gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
      }}
    >
      {rows.map((row, offset) => {
        const id = readRowKey({ key: keyField }, row);
        return (
          <ListSlot
            key={id}
            name={name}
            draw={props.draw}
            picker={props.picker}
            index={first + offset}
            id={id}
            row={row}
            features={props.features}
          />
        );
      })}
    </div>
  );
}

export interface VirtualListProps
  extends ListDrawing, RowFeatureProps, RowSelectionProps {
  title: BaseFieldDef;
  maxColumns: number;
  estimate: number;
}

// Everything a list of rows does but draw one: the cards and the list are two drawings over it.
export function VirtualList(host: VirtualListProps) {
  const { def } = useFilterGridMeta();
  const { selection } = useFilterGridState();
  const props = {
    ...host,
    onRowOpen: useRowOpener(host.onRowOpen),
    ...useRowWindow(),
    keyField: resolveKeyField(def),
  };
  const { name, rows, onEndReached, keyField, estimate } = props;
  const [fit, setFit] = useState(1);
  const columns = resolveCardColumns(fit, props.maxColumns);
  const latest = useLatest({ rows, onEndReached, keyField, columns, estimate });
  const [virtual] = useState(() => createListVirtualizer(() => latest.current));
  const { items, size } = useVirtualItems(virtual);
  const scroller = useRef<HTMLDivElement | null>(null);
  const shownColumns = useRef(columns);
  const view = useValueFormat();
  const [menu] = useState(() => createMenuController<GridRow>());
  const byId = new Map(
    rows.map((row) => [readRowKey({ key: keyField }, row), row] as const),
  );
  const order = [...byId.keys()];
  const latestOrder = useLatest(order);
  const readOrder = () => latestOrder.current;
  const picker = usePrimitive(rowPicker, {
    onPress: (id: string, event: KeyboardEvent) =>
      selection.press(id, readOrder(), event.shiftKey),
    onCommand: (id: string, command: RowCommand, el: HTMLElement) =>
      runCardCommand(props, byId.get(id), command, el),
  });

  useEffect(() => {
    virtual.refresh();
  }, [virtual, rows]);

  useEffect(() => {
    const previous = shownColumns.current;
    shownColumns.current = columns;
    const top = scroller.current?.scrollTop ?? 0;
    const line =
      virtual.items().find((item) => item.start + item.size > top)?.index ?? 0;
    virtual.reset();
    virtual.refresh();
    if (previous !== columns && line > 0) {
      virtual.scrollToIndex(Math.floor((line * previous) / columns), {
        align: "start",
      });
    }
  }, [virtual, columns]);

  if (isWindowBlank(props)) {
    return <FeedNotice {...props} />;
  }
  const features = createCardFeatures(
    resolveKeyField(def),
    props,
    props.title,
    readOrder,
    menu,
    view,
  );
  return (
    <LayoutFrame className={`fg-${name}`} data-part={name}>
      <div className={`fg-${name}-top`}>
        <SelectAll order={order} />
        <SelectionCell part={`${name}-top`}>
          <div className="fg-status">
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
          </div>
          <SelectionBar
            order={order}
            grouped={false}
            hasNext={props.hasNext}
            pages={props.pages}
            part={`${name}-selection`}
          >
            {props.selectionActions}
          </SelectionBar>
        </SelectionCell>
      </div>
      <div
        className={`fg-${name}-scroller`}
        data-part={`${name}-scroller`}
        data-stale={props.error ? "" : undefined}
        data-mounted={items.length}
        data-columns={columns}
        style={{ minHeight: 0, flex: "1 1 0%", overflow: "auto" }}
        ref={(el) => {
          if (!el) {
            return undefined;
          }
          scroller.current = el;
          setFit(fitCardColumns(el.offsetWidth));
          const disconnect = virtual.connect(el);
          // The border box, so a scrollbar that a new column count adds or removes cannot flip the count back.
          const observer = new ResizeObserver(([entry]) => {
            setFit(fitCardColumns(entry?.borderBoxSize[0]?.inlineSize ?? 0));
          });
          observer.observe(el);
          return () => {
            observer.disconnect();
            disconnect();
            scroller.current = null;
          };
        }}
      >
        <div style={{ position: "relative", height: size }}>
          {items.map((item) => (
            <ListLine
              key={readLineKey(rows, item.index, columns, keyField)}
              name={name}
              draw={props.draw}
              picker={picker}
              virtual={virtual}
              line={item.index}
              start={item.start}
              columns={columns}
              rows={rows}
              keyField={keyField}
              features={features}
            />
          ))}
        </div>
      </div>
      <RowActionsMenu
        controller={menu}
        rowActions={props.rowActions}
        onRowAction={props.onRowAction}
      />
    </LayoutFrame>
  );
}
