"use client";

import type { ReactNode } from "react";

import type { GridFunctions, PageResult } from "@kikstart/filter-grid";
import { FilterGridProvider } from "@kikstart/filter-grid-react";
import { FilterGridMessagesProvider } from "@kikstart/filter-grid-react/components";

import { listStorefrontFacets, listStorefrontPage } from "./storefront-actions";
import {
  STOREFRONT_GRID_DEF,
  STOREFRONT_PAGE_SIZE,
} from "./storefront-grid-def";

const STOREFRONT_FUNCTIONS: GridFunctions = {
  rows: (query) => listStorefrontPage(query),
  facets: (query) => listStorefrontFacets(query),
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
