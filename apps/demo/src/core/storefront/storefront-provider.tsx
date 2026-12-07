"use client";

import type { ReactNode } from "react";

import {
  encodeQuery,
  type FacetCount,
  type GridRow,
  type GridFunctions,
  type PageResult,
  type Problem,
  type QueryState,
} from "@kikstart/filter-grid";
import { FilterGridProvider } from "@kikstart/filter-grid-react";

import {
  STOREFRONT_GRID_DEF,
  STOREFRONT_PAGE_SIZE,
} from "./storefront-grid-def";

async function fetchStorefront<T>(
  read: "rows" | "facets",
  query: QueryState,
  signal: AbortSignal,
  facets: string[] = [],
): Promise<T | Problem> {
  const params = encodeQuery(STOREFRONT_GRID_DEF, query);
  for (const field of facets) {
    params.append("facet", field);
  }
  const response = await fetch(`/api/storefront/${read}?${params}`, {
    signal,
  });
  if (!response.headers.get("content-type")?.includes("application/json")) {
    return { code: "request_failed", params: {} };
  }
  return (await response.json()) as T | Problem;
}

async function getStorefrontRow(
  key: string,
  signal: AbortSignal,
): Promise<GridRow | null | Problem> {
  const params = new URLSearchParams({ key });
  const response = await fetch(`/api/storefront/row?${params}`, { signal });
  if (!response.headers.get("content-type")?.includes("application/json")) {
    return { code: "request_failed", params: {} };
  }
  return (await response.json()) as GridRow | null | Problem;
}

const STOREFRONT_FUNCTIONS: GridFunctions = {
  rows: (query, signal) => fetchStorefront<PageResult>("rows", query, signal),
  facets: ({ fields, ...query }, signal) =>
    fetchStorefront<FacetCount[]>("facets", query, signal, fields),
  row: getStorefrontRow,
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
      queryString={queryString}
      initialPage={initialPage}
      pageSize={STOREFRONT_PAGE_SIZE}
    >
      {children}
    </FilterGridProvider>
  );
}
