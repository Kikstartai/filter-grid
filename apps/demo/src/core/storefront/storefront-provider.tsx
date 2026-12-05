"use client";

import type { ReactNode } from "react";

import {
  encodeQuery,
  type GridFunctions,
  type PageResult,
  type QueryState,
} from "@kikstart/filter-grid";
import { FilterGridProvider } from "@kikstart/filter-grid-react";
import { FilterGridMessagesProvider } from "@kikstart/filter-grid-react/components";

import {
  listStorefrontFacetsAction,
  readStorefrontPageAction,
} from "./storefront-actions";
import {
  STOREFRONT_GRID_DEF,
  STOREFRONT_PAGE_SIZE,
} from "./storefront-grid-def";

function toWire(query: QueryState): string {
  return encodeQuery(STOREFRONT_GRID_DEF, query).toString();
}

const STOREFRONT_FUNCTIONS: GridFunctions = {
  rows: (query) => readStorefrontPageAction(toWire(query)),
  facets: (query) => listStorefrontFacetsAction(toWire(query)),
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
