"use client";

import {
  createCardVirtualizer,
  DEFAULT_CARD_COLUMNS,
  fitCardColumns,
  resolveCardColumns,
  rowPicker,
  type CardVirtualizer,
  type RowCommand,
} from "@kikstart/filter-grid/ui";
import { createMenuController } from "@ui-sdk/react/menu";
import {
  usePart,
  usePrimitive,
  type PrimitiveHandle,
} from "@ui-sdk/react/primitive";
import {
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";

import {
  getField,
  readRowKey,
  resolveKeyField,
  type GridRow,
  type BaseFieldDef,
  getFieldValue,
} from "@kikstart/filter-grid";
import { formatCell } from "@kikstart/filter-grid/messages";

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
import type { GridCells } from "./fields.ts";
import { useFormat, useValueFormat } from "./messages.tsx";
import { withData } from "./part-props.ts";
import {
  CardActions,
  createCardFeatures,
  RowActionsMenu,
  RowOpen,
  runCardCommand,
  type CardFeatures,
  type RowFeatureProps,
} from "./row-features.tsx";
import {
  RowCheck,
  SelectAll,
  SelectionBar,
  SelectionCell,
  type RowSelectionProps,
} from "./row-selection.tsx";
import { useRowWindow } from "./use-grid-feed.ts";
import { useLatest } from "./use-latest.ts";
import { LayoutFrame } from "./pending-layout.tsx";
import { useVirtualItems } from "./use-virtual-items.ts";

type PickerHandle = PrimitiveHandle<typeof rowPicker>;

export const NO_CELLS: GridCells = {};

export interface GridCardProps {
  row: GridRow;
  title: ReactNode;
}

export type GridCard = ComponentType<GridCardProps>;

interface CardValueProps {
  field: BaseFieldDef;
  row: GridRow;
  cells: GridCells;
}

export function CardValue({ field, row, cells }: CardValueProps) {
  const format = useFormat();
  const view = useValueFormat();
  const value = getFieldValue(field, row);
  const cell = cells[field.key];
  if (cell) {
    return cell(value, row);
  }
  return <bdi>{formatCell(format, field, value, view)}</bdi>;
}

interface CardFields {
  title: BaseFieldDef;
  badge: BaseFieldDef | null;
  details: BaseFieldDef[];
}

interface CardContentProps {
  id: string;
  row: GridRow;
  fields: CardFields;
  cells: GridCells;
  features: CardFeatures;
}

interface CardDetailsProps {
  row: GridRow;
  fields: BaseFieldDef[];
  cells: GridCells;
}

export function CardDetails({ row, fields, cells }: CardDetailsProps) {
  const format = useFormat();
  const view = useValueFormat();
  return (
    <dl className="fg-card-details">
      {fields.flatMap((field) => {
        const text = formatCell(format, field, getFieldValue(field, row), view);
        return text
          ? [
              <div key={field.key} className="fg-card-detail">
                <dt>
                  <bdi>{field.label}:</bdi>
                </dt>
                <dd>
                  <CardValue field={field} row={row} cells={cells} />
                </dd>
              </div>,
            ]
          : [];
      })}
    </dl>
  );
}

interface CardTitleProps {
  id: string;
  row: GridRow;
  features: CardFeatures;
  children: ReactNode;
}

export function CardTitle({ id, row, features, children }: CardTitleProps) {
  return (
    <RowOpen
      row={row}
      id={id}
      onRowOpen={features.onRowOpen}
      rowHref={features.rowHref}
    >
      {children}
    </RowOpen>
  );
}

interface CardBadgeProps {
  field: BaseFieldDef | null;
  row: GridRow;
  cells: GridCells;
}

function CardBadge({ field, row, cells }: CardBadgeProps) {
  if (!field) {
    return null;
  }
  return (
    <span
      className="fg-badge"
      data-value={String(getFieldValue(field, row) ?? "")}
    >
      <CardValue field={field} row={row} cells={cells} />
    </span>
  );
}

function CardBody({ id, row, fields, cells, features }: CardContentProps) {
  const { title, badge, details } = fields;
  return (
    <div className="fg-card">
      <div className="fg-card-head">
        <RowCheck id={id} readOrder={features.readOrder} />
        <div className="fg-card-title">
          <CardTitle id={id} row={row} features={features}>
            <bdi>{title.label}</bdi>{" "}
            <CardValue field={title} row={row} cells={cells} />
          </CardTitle>
        </div>
        <CardBadge field={badge} row={row} cells={cells} />
        <CardActions id={id} row={row} features={features} />
      </div>
      <CardDetails row={row} fields={details} cells={cells} />
    </div>
  );
}

interface CustomCardFrameProps extends CardTitleProps {
  card: GridCard;
}

export function CustomCardFrame({
  id,
  row,
  card: AppCard,
  features,
  children,
}: CustomCardFrameProps) {
  return (
    <>
      <div className="fg-card-head">
        <RowCheck id={id} readOrder={features.readOrder} />
        <CardActions id={id} row={row} features={features} />
      </div>
      <AppCard
        row={row}
        title={
          <CardTitle id={id} row={row} features={features}>
            {children}
          </CardTitle>
        }
      />
    </>
  );
}

interface CustomCardBodyProps extends CardContentProps {
  card: GridCard;
}

function CustomCardBody({
  id,
  row,
  fields,
  cells,
  card,
  features,
}: CustomCardBodyProps) {
  return (
    <div className="fg-card fg-card-custom">
      <CustomCardFrame id={id} row={row} card={card} features={features}>
        <CardValue field={fields.title} row={row} cells={cells} />
      </CustomCardFrame>
    </div>
  );
}

interface CardChoiceProps extends CardContentProps {
  card?: GridCard;
}

function CardContent({ card, ...props }: CardChoiceProps) {
  if (card) {
    return <CustomCardBody {...props} card={card} />;
  }
  return <CardBody {...props} />;
}

interface CardProps extends CardChoiceProps {
  picker: PickerHandle;
  index: number;
}

function Card({
  picker,
  index,
  id,
  row,
  fields,
  cells,
  card,
  features,
}: CardProps) {
  const open = useIsOpenRow(id);
  return usePart(
    picker,
    "card",
    { value: id },
    withData(
      {
        className: "fg-card-slot",
        "aria-label": features.labelOf(row),
        children: (
          <CardContent
            id={id}
            row={row}
            fields={fields}
            cells={cells}
            card={card}
            features={features}
          />
        ),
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

interface CardLineProps {
  picker: PickerHandle;
  virtual: CardVirtualizer;
  line: number;
  start: number;
  columns: number;
  rows: GridRow[];
  keyField?: string;
  fields: CardFields;
  cells: GridCells;
  card?: GridCard;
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

function CardLine(props: CardLineProps) {
  const { virtual, line, start, columns, keyField } = props;
  const first = line * columns;
  const rows = props.rows.slice(first, first + columns);
  return (
    <div
      // The ref reads the column count, so a line kept across a column change is measured again under the virtualizer's new key.
      ref={(el) => (columns > 0 ? virtual.measure(line, el) : undefined)}
      className="fg-card-line"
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
            picker={props.picker}
            index={first + offset}
            id={id}
            row={row}
            fields={props.fields}
            cells={props.cells}
            card={props.card}
            features={props.features}
          />
        );
      })}
    </div>
  );
}

interface CardListBaseProps extends RowFeatureProps {
  cells?: GridCells;
  titleField: string;
  maxColumns?: number;
  selectionActions?: RowSelectionProps["selectionActions"];
}

interface DefaultCardListProps extends CardListBaseProps {
  card?: undefined;
  badgeField: string;
}

interface CustomCardListProps extends CardListBaseProps {
  card: GridCard;
  badgeField?: string;
}

export type CardListProps = DefaultCardListProps | CustomCardListProps;

export function CardList(host: CardListProps) {
  const { def } = useFilterGridMeta();
  const { selection } = useFilterGridState();
  const props = {
    ...host,
    onRowOpen: useRowOpener(host.onRowOpen),
    ...useRowWindow(),
    keyField: resolveKeyField(def),
  };
  const { rows, onEndReached, titleField, badgeField, keyField } = props;
  const maxColumns = props.maxColumns ?? DEFAULT_CARD_COLUMNS;
  const [fit, setFit] = useState(1);
  const columns = resolveCardColumns(fit, maxColumns);
  const latest = useLatest({ rows, onEndReached, keyField, columns });
  const [virtual] = useState(() => createCardVirtualizer(() => latest.current));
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

  const title = getField(def, titleField);
  const badge = badgeField ? getField(def, badgeField) : null;
  if (isWindowBlank(props) || !title) {
    return <FeedNotice {...props} />;
  }
  if (!props.card && !badge) {
    return <FeedNotice {...props} />;
  }
  const fields: CardFields = {
    title,
    badge,
    details: def.fields.filter(
      (field) =>
        field.key !== titleField && field.key !== badgeField && !field.hidden,
    ),
  };
  const features = createCardFeatures(props, title, readOrder, menu, view);
  return (
    <LayoutFrame className="fg-list" data-part="list">
      <div className="fg-list-top">
        <SelectAll order={order} />
        <SelectionCell part="list-top">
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
            part="list-selection"
          >
            {props.selectionActions}
          </SelectionBar>
        </SelectionCell>
      </div>
      <div
        className="fg-list-scroller"
        data-part="list-scroller"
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
            <CardLine
              picker={picker}
              key={readLineKey(rows, item.index, columns, keyField)}
              virtual={virtual}
              line={item.index}
              start={item.start}
              columns={columns}
              rows={rows}
              keyField={keyField}
              fields={fields}
              cells={props.cells ?? NO_CELLS}
              card={props.card}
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
