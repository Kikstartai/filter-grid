"use client";

import type { ReactNode } from "react";

import {
  readGridQuery,
  encodeQuery,
  type GridRow,
  type GridFunctions,
  type PageResult,
  type Problem,
} from "@kikstart/filter-grid";
import { GRID_SERVER_MESSAGES } from "@/lib/grid-messages";
import { FilterGridProvider } from "@kikstart/filter-grid-react";

import {
  STOREFRONT_GRID_DEF,
  STOREFRONT_PAGE_SIZE,
} from "./storefront-grid-def";

async function readStorefront<T>(
  read: "rows" | "row",
  params: URLSearchParams,
  signal: AbortSignal,
): Promise<T | Problem> {
  const response = await fetch(`/api/storefront/${read}?${params}`, {
    signal,
  });
  if (!response.headers.get("content-type")?.includes("application/json")) {
    return { code: "request_failed", params: {} };
  }
  return (await response.json()) as T | Problem;
}

const STOREFRONT_FUNCTIONS: GridFunctions = {
  getRows: (request, signal) =>
    readStorefront<PageResult>(
      "rows",
      encodeQuery(STOREFRONT_GRID_DEF, request),
      signal,
    ),
  getRow: (key, signal) =>
    readStorefront<GridRow | null>("row", new URLSearchParams({ key }), signal),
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
