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
  removable: boolean;
}

export interface ShownFilters {
  shown: ShownFilter[];
  hidden: GridFilter[];
  active: string[];
  show: (key: string) => void;
  hide: (key: string) => void;
  remove: (shown: ShownFilter) => void;
}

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
    if (!filter || !field) {
      return [];
    }
    const filtered = active.includes(key);
    return [
      {
        filter,
        field,
        active: filtered,
        removable: !filter.required && (filtered || !filter.shown),
      },
    ];
  });
  const hide = (key: string) =>
    changeShown(keys.filter((item) => item !== key));
  return {
    shown,
    hidden: offered.filter((item) => !keys.includes(item.field)),
    active,
    show: (key) => changeShown([...keys, key]),
    hide,
    remove: ({ filter }) => {
      if (!filter.shown) {
        hide(filter.field);
        return;
      }
      dispatch({ type: "removeFilter", field: filter.field });
    },
  };
}
