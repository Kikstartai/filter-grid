"use client";

import { useState, type ReactNode } from "react";

import type { PageResult } from "@kikstart/filter-grid";
import { createPostgrestSource } from "@kikstart/filter-grid-postgrest";
import { FilterGridProvider } from "@kikstart/filter-grid-react";
import { FilterGridMessagesProvider } from "@kikstart/filter-grid-react/components";

import { createBrowserDataApiClient } from "@/lib/data-api-browser";

import {
  STOREFRONT_GRID_DEF,
  STOREFRONT_PAGE_SIZE,
  STOREFRONT_RELATION,
} from "./storefront-grid-def";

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
  const [server] = useState(() =>
    createPostgrestSource(STOREFRONT_GRID_DEF, createBrowserDataApiClient(), {
      relation: STOREFRONT_RELATION,
    }),
  );
  return (
    <FilterGridMessagesProvider locale="en-ZA" currency="ZAR">
      <FilterGridProvider
        def={STOREFRONT_GRID_DEF}
        server={server}
        queryString={queryString}
        initialPage={initialPage}
        pageSize={STOREFRONT_PAGE_SIZE}
      >
        {children}
      </FilterGridProvider>
    </FilterGridMessagesProvider>
  );
}
