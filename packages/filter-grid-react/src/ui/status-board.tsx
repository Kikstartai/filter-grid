"use client";

import { useState } from "react";

import {
  createBoardStore,
  formatValue,
  getLaneField,
  getLaneQueries,
  resolveKeyField,
  toProblem,
  type QueryState,
} from "@kikstart/filter-grid";

import {
  useCurrency,
  useLocale,
  useFormat,
  useFormatProblem,
} from "../components/messages.tsx";
import {
  StatusBoard as BaseStatusBoard,
  type BoardMoveDetails,
  type StatusBoardProps as BaseStatusBoardProps,
} from "../components/status-board.tsx";
import { useStoreValue } from "../components/use-store-value.ts";
import { nameProblem } from "../provider/filter-grid-format.ts";
import { useQueryState } from "../provider/filter-grid-hooks.ts";
import { useGridSelection } from "./data-grid.tsx";
import {
  useFilterGridActions,
  useFilterGridMeta,
} from "../provider/filter-grid-context.tsx";

export interface StatusBoardProps extends Pick<
  BaseStatusBoardProps,
  | "rowLabel"
  | "onRowOpen"
  | "rowHref"
  | "rowActions"
  | "onRowAction"
  | "selectionActions"
> {
  titleField: string;
  detailFields: string[];
  transitions?: [string, string][];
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
  const formatProblem = useFormatProblem();
  const locale = useLocale();
  const currency = useCurrency();
  const [board] = useState(() =>
    createBoardStore(def, source, queries, transitions ?? null),
  );
  const state = useStoreValue(board.subscribe, board.getState);
  const [error, setError] = useState<string | null>(null);
  const laneField = getLaneField(def);
  const selection = useGridSelection();

  if (!state.transitions) {
    return (
      <p className="qg-notice" data-board-state="loading">
        {format("loading")}
      </p>
    );
  }

  const onMove = async (id: string, to: string, details: BoardMoveDetails) => {
    try {
      await moveRow(board, { id, to, ...details });
      setError(null);
    } catch (failure) {
      const problem = toProblem(failure);
      setError(
        problem.code === "request_failed"
          ? format("move-failed")
          : formatProblem(nameProblem(format, def, problem)),
      );
      throw failure;
    }
  };

  return (
    <BaseStatusBoard
      {...features}
      {...selection}
      reorderable={board.reorderable}
      lanes={[...state.lanes].map(([status, lane]) => {
        return {
          id: status,
          label: laneField
            ? formatValue(laneField, status, locale, currency)
            : status,
          count: lane.count?.count ?? null,
          countCapped: lane.count?.capped ?? false,
          rows: lane.rows,
          hasNext: lane.hasNext,
          onEndReached: () => board.loadMore(status),
        };
      })}
      fields={def.fields}
      keyField={resolveKeyField(def)}
      titleField={titleField}
      detailFields={detailFields}
      onMove={onMove}
      canMove={board.canMove}
      message={error}
    />
  );
}

export function StatusBoard(props: StatusBoardProps) {
  const { def, source } = useFilterGridMeta();
  const format = useFormat();
  const query = useQueryState();
  const queries = getLaneQueries(def, query, source.capabilities);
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
