"use client";

import { createVirtualizer } from "@ui-sdk/core";
import { createMenuController, type MenuController } from "@ui-sdk/react/menu";
import { usePart } from "@ui-sdk/react/primitive";
import { useEffect, useRef, useState, type RefObject } from "react";

import { formatValue, readRowKey, type GridRow } from "@kikstart/query-grid";

import { FeedNotice, isWindowBlank, LoadedText } from "./feed-notice.tsx";
import type { FieldDef, RowWindow } from "./fields.ts";
import {
  formatCell,
  useCurrency,
  useLocale,
  useMessages,
} from "./messages.tsx";
import { FILL_COLUMN_STYLE, withData } from "./part-props.ts";
import {
  PickerCheckBox,
  PickerSelectionBar,
  RowActionsMenu,
  RowActionsTrigger,
  RowOpen,
  useRowPicker,
  type PickerHandle,
  type RowFeatureProps,
  type RowSelectionProps,
} from "./row-features.tsx";
import type { RowCommand } from "./row-picker.ts";
import { useLatest } from "./use-latest.ts";
import { useVirtualItems } from "./use-virtual-items.ts";

const CARD_ESTIMATE = 92;

const CARD_BREAKPOINTS = [640, 1024, 1440];

const DEFAULT_CARD_COLUMNS = CARD_BREAKPOINTS.length + 1;

export function fitCardColumns(inlineSize: number): number {
  return 1 + CARD_BREAKPOINTS.filter((min) => inlineSize >= min).length;
}

export function resolveCardColumns(fit: number, max: number): number {
  const cap = Number.isFinite(max) ? Math.floor(max) : DEFAULT_CARD_COLUMNS;
  return Math.max(1, Math.min(fit, cap));
}

interface ListWindow extends Pick<RowWindow, "rows" | "onEndReached"> {
  keyField?: string;
  columns: number;
}

type LatestWindow = RefObject<ListWindow>;

function createListVirtualizer(latest: LatestWindow) {
  return createVirtualizer({
    count: () => Math.ceil(latest.current.rows.length / latest.current.columns),
    estimate: () => CARD_ESTIMATE,
    key: (line) => {
      const { rows, columns, keyField } = latest.current;
      const row = rows[line * columns];
      return row ? readRowKey({ key: keyField }, row) : String(line);
    },
    overscan: 4,
    endThreshold: 20,
    onEnd: () => latest.current.onEndReached(),
  });
}

type ListVirtualizer = ReturnType<typeof createListVirtualizer>;

interface CardValueProps {
  field: FieldDef;
  row: GridRow;
}

function CardValue({ field, row }: CardValueProps) {
  const messages = useMessages();
  const locale = useLocale();
  const currency = useCurrency();
  const value = row[field.key] ?? null;
  if (field.cell) {
    return field.cell(value, row);
  }
  return <bdi>{formatCell(messages, field, value, locale, currency)}</bdi>;
}

interface CardFeatures extends RowFeatureProps {
  handle: PickerHandle;
  menu: MenuController<GridRow>;
  labelOf: (row: GridRow) => string;
}

interface CardContentProps {
  id: string;
  row: GridRow;
  features: CardFeatures;
}

function CardActions({ id, row, features }: CardContentProps) {
  if (!features.rowActions) {
    return null;
  }
  return (
    <RowActionsTrigger
      controller={features.menu}
      row={row}
      id={id}
      label={features.labelOf(row)}
      tabIndex={-1}
    />
  );
}

interface CardBodyProps extends CardContentProps {
  fields: FieldDef[];
}

function CardBody({ id, row, fields, features }: CardBodyProps) {
  const messages = useMessages();
  const locale = useLocale();
  const currency = useCurrency();
  const [title, badge, ...rest] = fields;
  return (
    <div className="qg-card">
      <div className="qg-card-head">
        <PickerCheckBox handle={features.handle} id={id} />
        <div className="qg-card-title">
          <RowOpen
            row={row}
            id={id}
            onRowOpen={features.onRowOpen}
            rowHref={features.rowHref}
          >
            <bdi>{title.label}</bdi> <CardValue field={title} row={row} />
          </RowOpen>
        </div>
        <span className="qg-badge" data-value={String(row[badge.key] ?? "")}>
          <CardValue field={badge} row={row} />
        </span>
        <CardActions id={id} row={row} features={features} />
      </div>
      <dl className="qg-card-details">
        {rest.flatMap((field) => {
          const text = formatCell(
            messages,
            field,
            row[field.key] ?? null,
            locale,
            currency,
          );
          return text
            ? [
                <div key={field.key} className="qg-card-detail">
                  <dt>
                    <bdi>{field.label}:</bdi>
                  </dt>
                  <dd>
                    <CardValue field={field} row={row} />
                  </dd>
                </div>,
              ]
            : [];
        })}
      </dl>
    </div>
  );
}

interface CardProps extends CardBodyProps {
  index: number;
}

function Card({ index, id, row, fields, features }: CardProps) {
  return usePart(
    features.handle,
    "card",
    { value: id },
    withData(
      {
        className: "qg-card-slot",
        "aria-label": features.labelOf(row),
        children: (
          <CardBody id={id} row={row} fields={fields} features={features} />
        ),
      },
      { "data-card": id, "data-index": index },
    ),
    "article",
  );
}

interface CardLineProps {
  virtual: ListVirtualizer;
  line: number;
  start: number;
  columns: number;
  rows: GridRow[];
  keyField?: string;
  fields: FieldDef[];
  features: CardFeatures;
}

function CardLine(props: CardLineProps) {
  const { virtual, line, start, columns, keyField, fields, features } = props;
  const first = line * columns;
  const rows = props.rows.slice(first, first + columns);
  return (
    <div
      ref={(el) => virtual.measure(line, el)}
      className="qg-card-line"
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
          <Card
            key={id}
            index={first + offset}
            id={id}
            row={row}
            fields={fields}
            features={features}
          />
        );
      })}
    </div>
  );
}

export interface CardListProps
  extends RowWindow, RowFeatureProps, RowSelectionProps {
  fields: FieldDef[];
  titleField: string;
  badgeField: string;
  keyField?: string;
  maxColumns?: number;
  resetKey?: unknown;
}

export function CardList(props: CardListProps) {
  const { rows, onEndReached, titleField, badgeField, keyField } = props;
  const maxColumns = props.maxColumns ?? DEFAULT_CARD_COLUMNS;
  const [fit, setFit] = useState(1);
  const columns = resolveCardColumns(fit, maxColumns);
  const latest = useLatest({ rows, onEndReached, keyField, columns });
  const [virtual] = useState(() => createListVirtualizer(latest));
  const { items, size } = useVirtualItems(virtual);
  const scroller = useRef<HTMLDivElement | null>(null);
  const shownColumns = useRef(columns);
  const locale = useLocale();
  const currency = useCurrency();
  const [menu] = useState(() => createMenuController<GridRow>());
  const keyOf = (row: GridRow) => readRowKey({ key: keyField }, row);
  const runCommand = (id: string, command: RowCommand): boolean => {
    const row = rows.find((candidate) => keyOf(candidate) === id);
    if (command === "open" && row && props.onRowOpen) {
      props.onRowOpen(row);
      return true;
    }
    const target = command === "open" ? "data-row-open" : "data-row-actions";
    const control = scroller.current?.querySelector<HTMLElement>(
      `[data-card="${CSS.escape(id)}"] [${target}]`,
    );
    control?.click();
    return Boolean(control);
  };
  const picker = useRowPicker({
    order: rows.map(keyOf),
    resetKey: props.resetKey,
    selectionKey: props.selectionKey,
    onSelectionChange: props.onSelectionChange,
    onCommand: runCommand,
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

  const lead = [titleField, badgeField];
  const fields = [
    ...props.fields.filter((field) => field.key === titleField),
    ...props.fields.filter((field) => field.key === badgeField),
    ...props.fields.filter(
      (field) => !lead.includes(field.key) && !field.hidden,
    ),
  ];

  if (isWindowBlank(props) || fields.length < 2) {
    return <FeedNotice {...props} />;
  }
  const title = fields[0];
  const features: CardFeatures = {
    handle: picker.handle,
    menu,
    labelOf: (row) =>
      props.rowLabel?.(row) ??
      formatValue(title, row[title.key] ?? null, locale, currency),
    onRowOpen: props.onRowOpen,
    rowHref: props.rowHref,
    rowActions: props.rowActions,
    onRowAction: props.onRowAction,
  };
  return (
    <div className="qg-list" data-part="list" style={FILL_COLUMN_STYLE}>
      <div className="qg-status">
        <LoadedText rows={rows} loading={props.loading} pages={props.pages} />
      </div>
      <PickerSelectionBar
        picker={picker}
        matchingCount={props.matchingCount}
        hasNext={props.hasNext}
        part="list-selection"
      >
        {props.selectionActions}
      </PickerSelectionBar>
      <div
        className="qg-list-scroller"
        data-part="list-scroller"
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
            <CardLine
              key={item.key}
              virtual={virtual}
              line={item.index}
              start={item.start}
              columns={columns}
              rows={rows}
              keyField={keyField}
              fields={fields}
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
    </div>
  );
}
