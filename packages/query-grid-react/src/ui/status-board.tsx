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
} from "@kikstart/query-grid";

import {
  formatProblemMessage,
  useCurrency,
  useLocale,
  useMessages,
} from "../components/messages.tsx";
import {
  StatusBoard as BaseStatusBoard,
  type BoardMoveDetails,
  type StatusBoardProps as BaseStatusBoardProps,
} from "../components/status-board.tsx";
import { useStoreValue } from "../components/use-store-value.ts";
import { useFacetState, useQueryState } from "../react/query-grid-hooks.ts";
import { useGridSelection } from "./data-grid.tsx";
import {
  useQueryGridActions,
  useQueryGridMeta,
} from "../react/query-grid-context.tsx";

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
  showCounts: boolean;
}

function BoardLanes({
  queries,
  showCounts,
  titleField,
  detailFields,
  transitions,
  ...features
}: BoardLanesProps) {
  const { def, source } = useQueryGridMeta();
  const { moveRow } = useQueryGridActions();
  const messages = useMessages();
  const locale = useLocale();
  const currency = useCurrency();
  const facetState = useFacetState();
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
        {messages.loading}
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
          ? messages.moveFailed
          : formatProblemMessage(messages, problem, locale),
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
        const facet = facetState.result.find(
          (item) => item.field === laneField?.key && item.value === status,
        );
        return {
          id: status,
          label: laneField
            ? formatValue(laneField, status, locale, currency)
            : status,
          count: showCounts && facet ? facet.count : null,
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
  const { def, source } = useQueryGridMeta();
  const messages = useMessages();
  const query = useQueryState();
  const queries = getLaneQueries(def, query, source.capabilities);
  if (!queries) {
    return (
      <p className="qg-notice" data-board-state="unavailable">
        {messages.boardUnavailable}
      </p>
    );
  }
  return (
    <BoardLanes
      key={JSON.stringify([...queries.values()])}
      queries={queries}
      showCounts={source.capabilities.isFacetCountExact(
        query,
        def.laneField ?? "",
      )}
      {...props}
    />
  );
}
