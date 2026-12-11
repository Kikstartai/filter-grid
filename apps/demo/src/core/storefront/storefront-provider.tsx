"use client";

import type { ReactNode } from "react";

import {
  readGridQuery,
  type GridRow,
  type GridFunctions,
  type PageResult,
  writeRowsRequestToUrl,
} from "@kikstart/filter-grid";
import { fetchGridRead } from "@/lib/grid-fetch";
import { GRID_SERVER_MESSAGES } from "@/lib/grid-messages";
import { FilterGridProvider } from "@kikstart/filter-grid-react";

import {
  STOREFRONT_GRID_DEF,
  STOREFRONT_PAGE_SIZE,
} from "./storefront-grid-def";

const STOREFRONT_FUNCTIONS: GridFunctions = {
  getRows: (request, signal) =>
    fetchGridRead<PageResult>(
      "/api/storefront/rows",
      writeRowsRequestToUrl(STOREFRONT_GRID_DEF, request),
      signal,
    ),
  getRow: (key, signal) =>
    fetchGridRead<GridRow | null>(
      "/api/storefront/row",
      new URLSearchParams({ key }),
      signal,
    ),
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
