"use client";

import type { ReactNode } from "react";

import {
  readGridQuery,
  writeLanesRequestToUrl,
  writeRowsRequestToUrl,
  type FieldOption,
  type GridFunctions,
  type GridRow,
  type LanesAnswer,
  type PageResult,
  type RowsAnswer,
} from "@kikstart/filter-grid";
import { FilterGridProvider } from "@kikstart/filter-grid-react";

import { fetchGridRead } from "@/lib/grid-fetch";
import { writeOptionSearchToUrl } from "@/lib/option-search-url";

import { moveOrders } from "./orders-actions";
import { exportOrders } from "./orders-export";
import { ORDER_MESSAGES } from "./orders-messages";
import { ORDERS_GRID_DEF } from "./orders-grid-def";

const ORDERS_LOCALE = "en-ZA";

const ORDERS_FUNCTIONS: GridFunctions = {
  getRows: (request, signal) =>
    fetchGridRead<RowsAnswer>(
      "/api/orders/rows",
      writeRowsRequestToUrl(ORDERS_GRID_DEF, request),
      signal,
    ),
  getLanes: (request, signal) =>
    fetchGridRead<LanesAnswer>(
      "/api/orders/lanes",
      writeLanesRequestToUrl(ORDERS_GRID_DEF, request),
      signal,
    ),
  getOptions: (field, search, signal) =>
    fetchGridRead<FieldOption[]>(
      "/api/orders/options",
      writeOptionSearchToUrl(field, search),
      signal,
    ),
  getRow: (key, signal) =>
    fetchGridRead<GridRow | null>(
      "/api/orders/row",
      new URLSearchParams({ key }),
      signal,
    ),
  export: exportOrders,
  moveRow: moveOrders,
};

interface OrdersQueryProviderProps {
  queryString: string;
  initialPage?: PageResult;
  children: ReactNode;
}

export function OrdersQueryProvider({
  queryString,
  initialPage,
  children,
}: OrdersQueryProviderProps) {
  return (
    <FilterGridProvider
      locale={ORDERS_LOCALE}
      currency="ZAR"
      messages={ORDER_MESSAGES}
      def={ORDERS_GRID_DEF}
      server={ORDERS_FUNCTIONS}
      initialState={{ query: readGridQuery(ORDERS_GRID_DEF, queryString) }}
      initialPage={initialPage}
    >
      {children}
    </FilterGridProvider>
  );
}
