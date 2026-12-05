"use client";

import { useEffect } from "react";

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

export function useRowWindow(): RowWindow {
  const { loadMore } = useFilterGridActions();
  const formatGridProblem = useFormatGridProblem();
  const state = useRowsState();
  return {
    rows: state.rows,
    hasNext: state.hasNext,
    onEndReached: loadMore,
    loading: state.status === "loading",
    error: state.error ? formatGridProblem(state.error) : null,
    pages: state.pages,
  };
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
