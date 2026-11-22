"use client";

import type { Virtualizer } from "@ui-sdk/core";
import { createMenuController, type MenuController } from "@ui-sdk/react/menu";
import {
  usePart,
  usePrimitive,
  type PrimitiveHandle,
} from "@ui-sdk/react/primitive";
import { useEffect, useRef, useState } from "react";

import {
  formatCount,
  formatValue,
  readRowKey,
  type BaseFieldDef,
  type GridRow,
} from "@kikstart/query-grid";

import {
  board,
  CARD_GAP,
  CARD_HEIGHT,
  type BoardMove,
  type BoardSource,
} from "./board-primitive.ts";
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

type BoardHandle = PrimitiveHandle<typeof board>;

export interface BoardLane {
  id: string;
  label: string;
  count?: number | null;
  rows: GridRow[];
  hasNext: boolean;
  onEndReached: () => void;
}

export interface BoardMoveDetails {
  from: string;
  index: number;
  after: string | null;
  before: string | null;
}

export interface StatusBoardProps extends RowFeatureProps, RowSelectionProps {
  lanes: BoardLane[];
  fields: BaseFieldDef[];
  titleField: string;
  detailFields: string[];
  onMove: (
    id: string,
    to: string,
    details: BoardMoveDetails,
  ) => void | Promise<unknown>;
  canMove: (from: string, to: string) => boolean;
  reorderable?: boolean;
  message?: string | null;
  keyField?: string;
}

interface CardFeatures extends RowFeatureProps {
  picker: PickerHandle;
  menu: MenuController<GridRow>;
  labelOf: (row: GridRow) => string;
}

interface BoardCardBodyProps {
  id: string;
  row: GridRow | undefined;
  title: BaseFieldDef;
  details: BaseFieldDef[];
  features: CardFeatures;
}

interface BoardCardActionsProps {
  id: string;
  row: GridRow;
  features: CardFeatures;
}

function BoardCardActions({ id, row, features }: BoardCardActionsProps) {
  if (!features.rowActions) {
    return null;
  }
  return (
    <span onPointerDown={(event) => event.stopPropagation()}>
      <RowActionsTrigger
        controller={features.menu}
        row={row}
        id={id}
        label={features.labelOf(row)}
        tabIndex={-1}
      />
    </span>
  );
}

function BoardCardBody({
  id,
  row,
  title,
  details,
  features,
}: BoardCardBodyProps) {
  const messages = useMessages();
  const locale = useLocale();
  const currency = useCurrency();
  if (!row) {
    return null;
  }
  return (
    <>
      <div className="qg-board-card-head">
        <PickerCheckBox handle={features.picker} id={id} />
        <div className="qg-board-card-title">
          <RowOpen
            row={row}
            id={id}
            onRowOpen={features.onRowOpen}
            rowHref={features.rowHref}
          >
            <bdi>
              {title.label}{" "}
              {formatCell(
                messages,
                title,
                row[title.key] ?? null,
                locale,
                currency,
              )}
            </bdi>
          </RowOpen>
        </div>
        <BoardCardActions id={id} row={row} features={features} />
      </div>
      {details.map((field) => (
        <div key={field.key} className="qg-board-card-detail">
          <bdi>
            {formatCell(
              messages,
              field,
              row[field.key] ?? null,
              locale,
              currency,
            )}
          </bdi>
        </div>
      ))}
    </>
  );
}

interface BoardCardProps extends BoardCardBodyProps {
  index: number;
  start: number;
}

function BoardCard({ id, index, start, row, ...content }: BoardCardProps) {
  return usePart(
    board,
    "card",
    { value: id },
    withData(
      {
        role: "listitem",
        className: "qg-board-card",
        "aria-label": row ? content.features.labelOf(row) : undefined,
        style: {
          position: "absolute" as const,
          top: 0,
          insetInline: CARD_GAP,
          boxSizing: "border-box" as const,
          overflow: "hidden",
          height: CARD_HEIGHT,
          transform: `translateY(${start + CARD_GAP}px)`,
        },
        children: <BoardCardBody id={id} row={row} {...content} />,
      },
      { "data-card": id, "data-index": index },
    ),
    "div",
  );
}

interface LaneContent {
  rows: Map<string, GridRow>;
  title: BaseFieldDef;
  details: BaseFieldDef[];
  features: CardFeatures;
}

interface LaneCardsProps extends LaneContent {
  ids: string[];
  virtual: Virtualizer;
}

function LaneCards({ ids, virtual, rows, ...content }: LaneCardsProps) {
  const { items, size } = useVirtualItems(virtual);
  return (
    <div
      data-mounted={items.length}
      style={{ position: "relative", height: size + CARD_GAP }}
    >
      {items.flatMap((item) => {
        const id = ids[item.index];
        return id
          ? [
              <BoardCard
                key={id}
                id={id}
                index={item.index}
                start={item.start}
                row={rows.get(id)}
                {...content}
              />,
            ]
          : [];
      })}
    </div>
  );
}

interface BoardLaneProps extends LaneContent {
  keyField: string | undefined;
  handle: BoardHandle;
  lane: BoardLane;
  syncVersion: number;
}

function BoardLaneColumn({
  handle,
  lane,
  syncVersion,
  keyField,
  ...content
}: BoardLaneProps) {
  const locale = useLocale();
  const [virtual] = useState(() => handle.api.virtualFor(lane.id));
  const laneRows = lane.rows;

  useEffect(() => {
    handle.api.setList(
      lane.id,
      laneRows.map((row) => readRowKey({ key: keyField }, row)),
    );
  }, [handle, keyField, lane.id, laneRows, syncVersion]);

  const list = usePart(
    handle,
    "column",
    { value: lane.id },
    withData(
      {
        role: "list",
        "aria-label": lane.label,
        className: "qg-board-list",
        style: { minHeight: 0, flex: "1 1 0%", overflowY: "auto" as const },
        children: (state: { ids: string[] }) => (
          <LaneCards ids={state.ids} virtual={virtual} {...content} />
        ),
      },
      { "data-column": lane.id, "data-loaded": laneRows.length },
    ),
    "div",
  );

  return (
    <section
      className="qg-board-column"
      style={{ display: "flex", flexDirection: "column", flexShrink: 0 }}
    >
      <header className="qg-board-column-head">
        <span>{lane.label}</span>
        <span className="qg-board-column-count" data-column-count={lane.id}>
          {lane.count === null || lane.count === undefined
            ? ""
            : formatCount(lane.count, locale)}
        </span>
      </header>
      {list}
    </section>
  );
}

const laneIds = new WeakMap<BoardLane["rows"], Set<string>>();

function listLaneIds(
  rows: BoardLane["rows"],
  keyField: string | undefined,
): Set<string> {
  const ids =
    laneIds.get(rows) ??
    new Set(rows.map((row) => readRowKey({ key: keyField }, row)));
  laneIds.set(rows, ids);
  return ids;
}

function laneOf(
  lanes: BoardLane[],
  id: string,
  keyField: string | undefined,
): BoardLane | null {
  return lanes.find((lane) => listLaneIds(lane.rows, keyField).has(id)) ?? null;
}

export function StatusBoard(props: StatusBoardProps) {
  const { lanes, fields, titleField, detailFields, message, keyField } = props;
  const messages = useMessages();
  const locale = useLocale();
  const currency = useCurrency();
  const latest = useLatest(props);
  const [syncVersion, setSyncVersion] = useState(0);
  const [menu] = useState(() => createMenuController<GridRow>());
  const columns = useRef<HTMLDivElement | null>(null);

  const onMove = (move: BoardMove) => {
    const resync = () => setSyncVersion((version) => version + 1);
    const settle = async () => {
      try {
        await latest.current.onMove(move.id, move.to, {
          from: move.from,
          index: move.index,
          after: move.after,
          before: move.before,
        });
      } catch {
        resync();
      }
    };
    void settle();
  };

  const rows = new Map(
    lanes.flatMap((lane) =>
      lane.rows.map(
        (row) => [readRowKey({ key: keyField }, row), row] as const,
      ),
    ),
  );
  const onCommand = (id: string, command: RowCommand) => {
    const row = rows.get(id);
    if (command === "open" && row && props.onRowOpen) {
      props.onRowOpen(row);
      return;
    }
    const target = command === "open" ? "data-row-open" : "data-row-actions";
    columns.current
      ?.querySelector<HTMLElement>(
        `[data-card="${CSS.escape(id)}"] [${target}]`,
      )
      ?.click();
  };

  const [source] = useState<BoardSource>(() => ({
    statusOf: (id) =>
      laneOf(latest.current.lanes, id, latest.current.keyField)?.id ?? null,
    allows: (from, to) => latest.current.canMove(from, to),
    loadMore: (list) =>
      latest.current.lanes.find((lane) => lane.id === list)?.onEndReached(),
  }));
  const handle = usePrimitive(board, {
    source,
    reorderable: props.reorderable ?? false,
    onMove,
    onCommand,
  });
  const picker = useRowPicker({
    order: [...rows.keys()],
    selectionKey: props.selectionKey,
    onSelectionChange: props.onSelectionChange,
  });

  const title = fields.find((field) => field.key === titleField);
  if (!title) {
    return null;
  }
  const details = detailFields.flatMap(
    (key) => fields.find((field) => field.key === key) ?? [],
  );
  const help = props.reorderable
    ? messages.boardReorderHelp
    : messages.boardHelp;
  const features: CardFeatures = {
    picker: picker.handle,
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
    <div className="qg-board" data-part="board" style={FILL_COLUMN_STYLE}>
      <p
        className="qg-board-message"
        data-board-message
        data-error={message ? "" : undefined}
      >
        <bdi>{message ?? help}</bdi>
      </p>
      <PickerSelectionBar
        picker={picker}
        matchingCount={props.matchingCount}
        hasNext={lanes.some((lane) => lane.hasNext)}
        part="board-selection"
      >
        {props.selectionActions}
      </PickerSelectionBar>
      <div
        ref={columns}
        className="qg-board-columns"
        style={{
          display: "flex",
          minHeight: 0,
          flex: "1 1 0%",
          overflowX: "auto",
        }}
      >
        {lanes.map((lane) => (
          <BoardLaneColumn
            key={lane.id}
            handle={handle}
            lane={lane}
            keyField={keyField}
            rows={rows}
            title={title}
            details={details}
            features={features}
            syncVersion={syncVersion}
          />
        ))}
      </div>
      <RowActionsMenu
        controller={menu}
        rowActions={props.rowActions}
        onRowAction={props.onRowAction}
      />
    </div>
  );
}
