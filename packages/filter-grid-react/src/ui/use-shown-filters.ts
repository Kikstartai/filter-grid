"use client";

import { useState } from "react";

import {
  getField,
  listFilteredFields,
  listOfferedFilters,
  listShownFilters,
  normalizeShownFilters,
  planShownChange,
  type BaseFieldDef,
  type GridFilter,
} from "@kikstart/filter-grid";

import {
  useFilterGridActions,
  useFilterGridMeta,
} from "../provider/filter-grid-context.tsx";
import { useEditMode, useQueryState } from "../provider/filter-grid-hooks.ts";

export interface ShownFilter {
  filter: GridFilter;
  field: BaseFieldDef;
  active: boolean;
}

export interface ShownFilters {
  shown: ShownFilter[];
  parked: GridFilter[];
  active: string[];
  show: (key: string) => void;
  hide: (key: string) => void;
}

// The pill bar and the sidebar show the same filters: core's pick of the unparked, required and active ones, plus what the user added from "+ Add".
export function useShownFilters(): ShownFilters {
  const { def, source } = useFilterGridMeta();
  const query = useQueryState();
  const editing = useEditMode();
  const { dispatch } = useFilterGridActions();
  const offered = listOfferedFilters(def, source);
  const [picked, setPicked] = useState<string[] | null>(null);
  const [dropping, setDropping] = useState<string[]>([]);
  const active = listFilteredFields(query);
  const state = normalizeShownFilters({ offered, picked, active, dropping });
  if (state.dropping !== dropping) {
    setDropping(state.dropping);
  }
  if (state.picked !== picked) {
    setPicked(state.picked);
  }
  const keys = listShownFilters(state);
  const changeShown = (next: string[]) => {
    const change = planShownChange(
      def,
      source.capabilities,
      state,
      next,
      editing,
    );
    if (change.action) {
      dispatch(change.action);
    }
    setDropping(change.removed);
    setPicked(change.kept);
  };
  const shown = keys.flatMap((key) => {
    const filter = offered.find((item) => item.field === key);
    const field = getField(def, key);
    return filter && field
      ? [{ filter, field, active: active.includes(key) }]
      : [];
  });
  return {
    shown,
    parked: offered.filter((item) => !keys.includes(item.field)),
    active,
    show: (key) => changeShown([...keys, key]),
    hide: (key) => changeShown(keys.filter((item) => item !== key)),
  };
}
