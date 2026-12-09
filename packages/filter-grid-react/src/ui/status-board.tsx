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
  type BoardMove,
  type BoardSource,
} from "@kikstart/filter-grid/ui";
import {
  CardTitle,
  CardValue,
  CustomCardFrame,
  NO_CELLS,
  type GridCard,
} from "./card-list.tsx";
import type { GridCells } from "./fields.ts";
import { useValueFormat, useLocale, useFormat } from "./messages.tsx";
import { FILL_COLUMN_STYLE, withData } from "./part-props.ts";
import {
  CardActions,
  createCardFeatures,
  PickerCheckBox,
  PickerSelectionBar,
  RowActionsMenu,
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
import { LayoutFrame } from "./pending-layout.tsx";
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

export interface BoardColumnsProps extends RowFeatureProps, RowSelectionProps {
  lanes: BoardLane[];
  fields: BaseFieldDef[];
  titleField: string;
  detailFields: string[];
  card?: GridCard;
  cells?: GridCells;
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

interface BoardCardContent {
  title: BaseFieldDef;
  details: BaseFieldDef[];
  card: GridCard | undefined;
  cells: GridCells;
  features: CardFeatures;
}

interface BoardCardBodyProps {
  id: string;
  row: GridRow;
  title: BaseFieldDef;
  details: BaseFieldDef[];
  cells: GridCells;
  features: CardFeatures;
}

function DefaultBoardCardBody({
  id,
  row,
  title,
  details,
  cells,
  features,
}: BoardCardBodyProps) {
  return (
    <>
      <div className="fg-board-card-head">
        <PickerCheckBox handle={features.picker} id={id} />
        <div className="fg-board-card-title">
          <CardTitle id={id} row={row} features={features}>
            <bdi>{title.label}</bdi>{" "}
            <CardValue field={title} row={row} cells={cells} />
          </CardTitle>
        </div>
        <CardActions id={id} row={row} features={features} />
      </div>
      {details.map((field) => (
        <div key={field.key} className="fg-board-card-detail">
          <CardValue field={field} row={row} cells={cells} />
        </div>
      ))}
    </>
  );
}

interface BoardCardChoiceProps extends BoardCardContent {
  id: string;
  row: GridRow | undefined;
}

function BoardCardBody({ row, card, ...props }: BoardCardChoiceProps) {
  if (!row) {
    return null;
  }
  if (card) {
    return (
      <CustomCardFrame
        id={props.id}
        row={row}
        card={card}
        features={props.features}
      >
        <CardValue field={props.title} row={row} cells={props.cells} />
      </CustomCardFrame>
    );
  }
  return <DefaultBoardCardBody {...props} row={row} />;
}

interface BoardCardProps extends BoardCardChoiceProps {
  index: number;
  start: number;
  virtual: Virtualizer;
}

function BoardCard({
  id,
  index,
  start,
  row,
  virtual,
  ...content
}: BoardCardProps) {
  return (
    <div
      ref={(el) => virtual.measure(index, el)}
      className="fg-board-slot"
      style={{
        position: "absolute",
        top: 0,
        insetInline: 0,
        boxSizing: "border-box",
        paddingBlockStart: CARD_GAP,
        paddingInline: CARD_GAP,
        transform: `translateY(${start}px)`,
      }}
    >
      <BoardCardPart id={id} index={index} row={row} {...content} />
    </div>
  );
}

interface BoardCardPartProps extends BoardCardChoiceProps {
  index: number;
}

function BoardCardPart({ id, index, row, ...content }: BoardCardPartProps) {
  const open = useIsOpenRow(id);
  return usePart(
    board,
    "card",
    { value: id },
    withData(
      {
        role: "listitem",
        className: content.card
          ? "fg-board-card fg-card-custom"
          : "fg-board-card",
        "aria-label": row ? content.features.labelOf(row) : undefined,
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

interface LaneContent extends BoardCardContent {
  rows: Map<string, GridRow>;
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
                virtual={virtual}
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
    handle.api.setList(lane.id, listLaneKeys(laneRows, keyField));
  }, [handle, keyField, lane.id, laneRows, syncVersion]);

  const list = usePart(
    handle,
    "column",
    { value: lane.id },
    withData(
      {
        role: "list",
        "aria-label": lane.label,
        className: "fg-board-list",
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
      className="fg-board-column"
      style={{ display: "flex", flexDirection: "column", flexShrink: 0 }}
    >
      <header className="fg-board-column-head">
        <span>{lane.label}</span>
        <span className="fg-board-column-count" data-column-count={lane.id}>
          <LaneCount count={lane.count} />
        </span>
      </header>
      {list}
    </section>
  );
}

const laneKeys = new WeakMap<BoardLane["rows"], string[]>();
const laneIds = new WeakMap<BoardLane["rows"], Set<string>>();

function listLaneKeys(
  rows: BoardLane["rows"],
  keyField: string | undefined,
): string[] {
  const cached = laneKeys.get(rows);
  if (cached) {
    return cached;
  }
  const keys = rows.map((row) => readRowKey({ key: keyField }, row));
  laneKeys.set(rows, keys);
  return keys;
}

function listLaneIds(
  rows: BoardLane["rows"],
  keyField: string | undefined,
): Set<string> {
  const ids = laneIds.get(rows) ?? new Set(listLaneKeys(rows, keyField));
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

export function BoardColumns(props: BoardColumnsProps) {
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
    idsOf: (list) => {
      const lane = latest.current.lanes.find((item) => item.id === list);
      return lane ? listLaneKeys(lane.rows, latest.current.keyField) : [];
    },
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
    <div className="fg-board" data-part="board" style={FILL_COLUMN_STYLE}>
      <SelectionCell part="board-top">
        <p
          className="fg-board-message"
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
        className="fg-board-columns"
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
            card={props.card}
            cells={props.cells ?? NO_CELLS}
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

interface StatusBoardBaseProps extends RowFeatureProps {
  titleField: string;
  cells?: GridCells;
  transitions?: [string, string][];
  selectionActions?: RowSelectionProps["selectionActions"];
}

interface DefaultStatusBoardProps extends StatusBoardBaseProps {
  card?: undefined;
  detailFields: string[];
}

interface CustomStatusBoardProps extends StatusBoardBaseProps {
  card: GridCard;
  detailFields?: string[];
}

export type StatusBoardProps = DefaultStatusBoardProps | CustomStatusBoardProps;

type BoardLanesProps = StatusBoardProps & {
  queries: Map<string, QueryState>;
};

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
      <div className="fg-notice-loading" data-board-state="loading">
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
      detailFields={detailFields ?? []}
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
      <p className="fg-notice" data-board-state="unavailable">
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
  return (
    <LayoutFrame>
      <StatusBoardContent {...props} />
    </LayoutFrame>
  );
}
