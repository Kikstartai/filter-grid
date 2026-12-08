"use client";

import type { Virtualizer } from "@ui-sdk/core";
import { createMenuController } from "@ui-sdk/react/menu";
import {
  usePart,
  usePrimitive,
  type PrimitiveHandle,
} from "@ui-sdk/react/primitive";
import { useEffect, useRef, useState } from "react";

import {
  createBoardStore,
  formatValue,
  getLaneField,
  getLaneQueries,
  readRowKey,
  resolveKeyField,
  toProblem,
  formatCount,
  type BaseFieldDef,
  type GridRow,
  type QueryState,
} from "@kikstart/filter-grid";
import { formatCell } from "@kikstart/filter-grid/messages";

import {
  useFilterGridActions,
  useFilterGridMeta,
} from "../provider/filter-grid-context.tsx";
import {
  useBoardSlot,
  useFormatGridProblem,
  useQueryState,
  useIsOpenRow,
  useRowOpener,
} from "../provider/filter-grid-hooks.ts";
import {
  board,
  CARD_GAP,
  CARD_HEIGHT,
  type BoardMove,
  type BoardSource,
} from "@kikstart/filter-grid/ui";
import { useValueFormat, useLocale, useFormat } from "./messages.tsx";
import { FILL_COLUMN_STYLE, withData } from "./part-props.ts";
import {
  CardActions,
  createCardFeatures,
  PickerCheckBox,
  PickerSelectionBar,
  RowActionsMenu,
  RowOpen,
  runCardCommand,
  SelectionCell,
  useRowPicker,
  type CardFeatures,
  type RowFeatureProps,
  type RowSelectionProps,
} from "./row-features.tsx";
import type { RowCommand } from "@kikstart/filter-grid/ui";
import { useGridSelection } from "./use-grid-feed.ts";
import { useLatest } from "./use-latest.ts";
import { LoadingDots } from "./loading-dots.tsx";
import { framedLayoutStyle, PendingLayout } from "./pending-layout.tsx";
import { useStoreValue } from "./use-store-value.ts";
import { useVirtualItems } from "./use-virtual-items.ts";

type BoardHandle = PrimitiveHandle<typeof board>;

interface BoardLane {
  id: string;
  label: string;
  count: number | null;
  rows: GridRow[];
  hasNext: boolean;
  onEndReached: () => void;
}

interface BoardMoveDetails {
  from: string;
  index: number;
  after: string | null;
  before: string | null;
}

interface BoardColumnsProps extends RowFeatureProps, RowSelectionProps {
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

interface BoardCardBodyProps {
  id: string;
  row: GridRow | undefined;
  title: BaseFieldDef;
  details: BaseFieldDef[];
  features: CardFeatures;
}

function BoardCardBody({
  id,
  row,
  title,
  details,
  features,
}: BoardCardBodyProps) {
  const format = useFormat();
  const view = useValueFormat();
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
              {formatCell(format, title, row[title.key] ?? null, view)}
            </bdi>
          </RowOpen>
        </div>
        <CardActions id={id} row={row} features={features} />
      </div>
      {details.map((field) => (
        <div key={field.key} className="qg-board-card-detail">
          <bdi>{formatCell(format, field, row[field.key] ?? null, view)}</bdi>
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
  const open = useIsOpenRow(id);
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
      {
        "data-card": id,
        "data-index": index,
        "data-open-row": open ? "" : undefined,
      },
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

interface LaneCountProps {
  count: number | null;
}

function LaneCount({ count }: LaneCountProps) {
  const locale = useLocale();
  if (count === null) {
    return null;
  }
  return <bdi>{formatCount(count, locale)}</bdi>;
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
          <LaneCount count={lane.count} />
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

function BoardColumns(props: BoardColumnsProps) {
  const { lanes, fields, titleField, detailFields, message, keyField } = props;
  const format = useFormat();
  const view = useValueFormat();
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
    onCommand: (id: string, command: RowCommand, el: HTMLElement) =>
      runCardCommand(props, rows.get(id), command, el),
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
    ? format("board-reorder-help")
    : format("board-help");
  const features = createCardFeatures(props, title, picker.handle, menu, view);
  return (
    <div className="qg-board" data-part="board" style={FILL_COLUMN_STYLE}>
      <SelectionCell part="board-top">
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
      </SelectionCell>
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

export interface StatusBoardProps extends RowFeatureProps {
  titleField: string;
  detailFields: string[];
  transitions?: [string, string][];
  selectionActions?: RowSelectionProps["selectionActions"];
}

interface BoardLanesProps extends StatusBoardProps {
  queries: Map<string, QueryState>;
}

function BoardLanes({
  queries,
  titleField,
  detailFields,
  transitions,
  ...features
}: BoardLanesProps) {
  const { def, source } = useFilterGridMeta();
  const { moveRow } = useFilterGridActions();
  const format = useFormat();
  const formatGridProblem = useFormatGridProblem();
  const view = useValueFormat();
  const [boardStore] = useState(() =>
    createBoardStore(def, source, queries, transitions ?? null),
  );
  useBoardSlot(boardStore);
  const state = useStoreValue(boardStore.subscribe, boardStore.getState);
  const [error, setError] = useState<string | null>(null);
  const laneField = getLaneField(def);
  const selection = useGridSelection();

  if (!state.transitions) {
    return (
      <div className="qg-notice-loading" data-board-state="loading">
        <LoadingDots label={format("loading")} />
      </div>
    );
  }

  const onMove = async (id: string, to: string, details: BoardMoveDetails) => {
    try {
      await moveRow(boardStore, { id, to, ...details });
      setError(null);
    } catch (failure) {
      const problem = toProblem(failure);
      setError(
        problem.code === "request_failed"
          ? format("move-failed")
          : formatGridProblem(problem),
      );
      throw failure;
    }
  };

  return (
    <BoardColumns
      {...features}
      {...selection}
      reorderable={boardStore.reorderable}
      lanes={[...state.lanes].map(([status, lane]) => {
        return {
          id: status,
          label: laneField ? formatValue(laneField, status, view) : status,
          count: lane.count,
          rows: lane.rows,
          hasNext: lane.hasNext,
          onEndReached: () => boardStore.loadMore(status),
        };
      })}
      fields={def.fields}
      keyField={resolveKeyField(def)}
      titleField={titleField}
      detailFields={detailFields}
      onMove={onMove}
      canMove={boardStore.canMove}
      message={error ?? (state.problem && formatGridProblem(state.problem))}
    />
  );
}

function StatusBoardContent(given: StatusBoardProps) {
  const props = { ...given, onRowOpen: useRowOpener(given.onRowOpen) };
  const { def, source } = useFilterGridMeta();
  const format = useFormat();
  const query = useQueryState();
  const queries = getLaneQueries(def, query, source);
  if (!queries) {
    return (
      <p className="qg-notice" data-board-state="unavailable">
        {format("board-unavailable")}
      </p>
    );
  }
  return (
    <BoardLanes
      key={JSON.stringify([...queries.values()])}
      queries={queries}
      {...props}
    />
  );
}

export function StatusBoard(props: StatusBoardProps) {
  const { def } = useFilterGridMeta();
  return (
    <>
      <PendingLayout />
      <div className="qg-board-frame" style={framedLayoutStyle(def.id)}>
        <StatusBoardContent {...props} />
      </div>
    </>
  );
}
