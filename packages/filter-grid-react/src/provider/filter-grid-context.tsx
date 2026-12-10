"use client";

import { createContext, use } from "react";

import type {
  GridActions,
  GridMeta,
  GridStoreState,
  GridStores,
} from "@kikstart/filter-grid";

export type FilterGridState = GridStoreState;

export type FilterGridActions = GridActions;

export type FilterGridMeta = GridMeta;

export type FilterGridContextValue = GridStores;

export const FilterGridContext = createContext<FilterGridContextValue | null>(
  null,
);

function useFilterGrid(): FilterGridContextValue {
  const value = use(FilterGridContext);
  if (!value) {
    throw new Error("useFilterGrid needs a FilterGridProvider above it");
  }
  return value;
}

export function useFilterGridState(): FilterGridState {
  return useFilterGrid().state;
}

export function useFilterGridActions(): FilterGridActions {
  return useFilterGrid().actions;
}

export function useFilterGridMeta(): FilterGridMeta {
  return useFilterGrid().meta;
}
