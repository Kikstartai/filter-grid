"use client";

import type { ReactNode } from "react";

import {
  readGridQuery,
  type GridFunctions,
  type PageResult,
  rowsQueryToSearchParams,
} from "@kikstart/filter-grid";
import { GRID_SERVER_MESSAGES } from "@/lib/grid-messages";
import { FilterGridProvider } from "@kikstart/filter-grid-react";

import {
  STOREFRONT_GRID_DEF,
  STOREFRONT_PAGE_SIZE,
} from "./storefront-grid-def";

const STOREFRONT_FUNCTIONS: GridFunctions = {
  getRows: async (query, signal) => {
    const response = await fetch(
      `/api/storefront/rows?${rowsQueryToSearchParams(query)}`,
      { signal },
    );
    return response.json();
  },
  getRow: async (key, signal) => {
    const response = await fetch(
      `/api/storefront/row?${new URLSearchParams({ key })}`,
      { signal },
    );
    return response.json();
  },
};

interface StorefrontProviderProps {
  queryString: string;
  initialPage: PageResult;
  children: ReactNode;
}

export function StorefrontProvider({
  queryString,
  initialPage,
  children,
}: StorefrontProviderProps) {
  return (
    <FilterGridProvider
      locale="en-ZA"
      currency="ZAR"
      def={STOREFRONT_GRID_DEF}
      server={STOREFRONT_FUNCTIONS}
      messages={GRID_SERVER_MESSAGES}
      initialState={{ query: readGridQuery(STOREFRONT_GRID_DEF, queryString) }}
      initialPage={initialPage}
      pageSize={STOREFRONT_PAGE_SIZE}
    >
      {children}
    </FilterGridProvider>
  );
}
