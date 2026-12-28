"use client";

import { useEffect } from "react";

import { canRetry, type Problem, type RowsState } from "@kikstart/filter-grid";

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
import { useStoreValue } from "./use-store-value.ts";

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

export interface GridSelectionBinding {
  allMatching: boolean;
  // What the store holds now: a view that replaces another mounts with the old answer, after the other has released it.
  isAllMatching: () => boolean;
  onSelectionChange: (ids: string[], loaded: number) => void;
  onSelectMatching: (ids: string[]) => void;
  selectionKey: number;
  matchingCount: string | null;
}

export function useGridSelection(): GridSelectionBinding {
  const { selection } = useFilterGridState();
  const state = useStoreValue(selection.subscribe, selection.get);
  useEffect(() => selection.release, [selection]);
  return {
    allMatching: state.allMatching,
    isAllMatching: () => selection.get().allMatching,
    onSelectionChange: selection.change,
    onSelectMatching: selection.selectMatching,
    selectionKey: state.key,
    matchingCount: useMatchingCount(),
  };
}
