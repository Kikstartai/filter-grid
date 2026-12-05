"use client";

import { useEffect } from "react";

import type { Problem, RowsState } from "@kikstart/filter-grid";

import {
  useFilterGridActions,
  useFilterGridState,
} from "../provider/filter-grid-context.tsx";
import {
  useFormatGridProblem,
  useMatchingCount,
  useRowsState,
} from "../provider/filter-grid-hooks.ts";
import type { RowWindow } from "./fields.ts";
import type { GridSelection } from "./data-grid.tsx";
import { useStoreValue } from "./use-store-value.ts";

export interface FeedWindow extends RowWindow {
  resetKey: unknown;
}

export function toRowWindow(
  state: RowsState,
  loadMore: () => void,
  formatGridProblem: (problem: Problem) => string,
): FeedWindow {
  return {
    rows: state.rows,
    hasNext: state.hasNext,
    onEndReached: loadMore,
    loading: state.status === "loading",
    error: state.error ? formatGridProblem(state.error) : null,
    pages: state.pages,
    resetKey: state.query,
  };
}

export function useRowWindow(): FeedWindow {
  const { loadMore } = useFilterGridActions();
  return toRowWindow(useRowsState(), loadMore, useFormatGridProblem());
}

export function useGridSelection() {
  const { selection } = useFilterGridState();
  const state = useStoreValue(selection.subscribe, selection.get);
  useEffect(
    () => () =>
      selection.set({ ...selection.get(), ids: [], allMatching: false }),
    [selection],
  );
  return {
    onSelectionChange: (next: GridSelection) =>
      selection.set({ ...selection.get(), ...next }),
    selectionKey: state.key,
    matchingCount: useMatchingCount(),
  };
}
