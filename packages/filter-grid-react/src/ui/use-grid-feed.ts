"use client";

import { canRetry, type Problem, type RowsState } from "@kikstart/filter-grid";

import { useFilterGridActions } from "../provider/filter-grid-context.tsx";
import {
  useFormatGridProblem,
  useRowsState,
} from "../provider/filter-grid-hooks.ts";
import type { RowWindow } from "./fields.ts";

export interface FeedWindow extends RowWindow {
  resetKey: unknown;
}

export function toRowWindow(
  state: RowsState,
  loadMore: () => void,
  formatGridProblem: (problem: Problem) => string,
  retry: () => void,
): FeedWindow {
  return {
    rows: state.rows,
    hasNext: state.hasNext,
    onEndReached: loadMore,
    onRetry: canRetry(state) ? retry : undefined,
    loading: state.status === "loading",
    error: state.error ? formatGridProblem(state.error) : null,
    pages: state.pages,
    resetKey: state.query,
  };
}

export function useRowWindow(): FeedWindow {
  const { loadMore, retryMore } = useFilterGridActions();
  return toRowWindow(
    useRowsState(),
    loadMore,
    useFormatGridProblem(),
    retryMore,
  );
}
