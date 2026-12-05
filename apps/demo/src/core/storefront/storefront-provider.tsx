"use client";

import type { ReactNode } from "react";

import {
  encodeQuery,
  type FacetCount,
  type GridFunctions,
  type PageResult,
  type Problem,
  type QueryState,
} from "@kikstart/filter-grid";
import { FilterGridProvider } from "@kikstart/filter-grid-react";
import { FilterGridMessagesProvider } from "@kikstart/filter-grid-react/components";

import {
  STOREFRONT_GRID_DEF,
  STOREFRONT_PAGE_SIZE,
} from "./storefront-grid-def";

async function fetchStorefront<T>(
  read: "rows" | "facets",
  query: QueryState,
  signal: AbortSignal,
): Promise<T | Problem> {
  const search = encodeQuery(STOREFRONT_GRID_DEF, query).toString();
  const response = await fetch(`/api/storefront/${read}?${search}`, {
    signal,
  });
  if (!response.headers.get("content-type")?.includes("application/json")) {
    return { code: "request_failed", params: {} };
  }
  return (await response.json()) as T | Problem;
}

const STOREFRONT_FUNCTIONS: GridFunctions = {
  rows: (query, signal) => fetchStorefront<PageResult>("rows", query, signal),
  facets: (query, signal) =>
    fetchStorefront<FacetCount[]>("facets", query, signal),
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
    <FilterGridMessagesProvider locale="en-ZA" currency="ZAR">
      <FilterGridProvider
        def={STOREFRONT_GRID_DEF}
        server={STOREFRONT_FUNCTIONS}
        queryString={queryString}
        initialPage={initialPage}
        pageSize={STOREFRONT_PAGE_SIZE}
      >
        {children}
      </FilterGridProvider>
    </FilterGridMessagesProvider>
  );
}
