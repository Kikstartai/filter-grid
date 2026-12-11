"use client";

import type { ReactNode } from "react";

import {
  readGridQuery,
  writeRowsRequestToUrl,
  type GridFunctions,
  type PageResult,
  type RowsAnswer,
} from "@kikstart/filter-grid";
import {
  dataApiLanes,
  dataApiMoveRow,
  dataApiOptions,
  dataApiRow,
} from "@/lib/grid-postgrest";
import { FilterGridProvider } from "@kikstart/filter-grid-react";

import { useDataApi } from "@/lib/data-api-browser";
import { fetchGridRead } from "@/lib/grid-fetch";

import { exportOrders } from "./orders-export";
import { ORDER_MESSAGES } from "./orders-messages";
import { ORDERS_GRID_DEF } from "./orders-grid-def";
import { ORDERS_LANES, ORDERS_LOOKUPS } from "./orders-tables";

const ORDERS_LOCALE = "en-ZA";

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
  const dataApi = useDataApi();
  const server: GridFunctions = {
    getRows: (request, signal) =>
      fetchGridRead<RowsAnswer>(
        "/api/orders/rows",
        writeRowsRequestToUrl(ORDERS_GRID_DEF, request),
        signal,
      ),
    getLanes: (request, signal) =>
      dataApiLanes(
        dataApi,
        "orders_grid",
        ORDERS_GRID_DEF,
        ORDERS_LANES,
        request,
        signal,
      ),
    getOptions: (field, search, signal) =>
      dataApiOptions(
        dataApi,
        "orders_grid",
        ORDERS_GRID_DEF,
        ORDERS_LOOKUPS,
        field,
        search,
        signal,
      ),
    getRow: (key, signal) =>
      dataApiRow(dataApi, "orders_grid", ORDERS_GRID_DEF, key, signal),
    export: exportOrders,
    moveRow: (intent) =>
      dataApiMoveRow(dataApi, "move_orders", ORDERS_GRID_DEF, intent),
  };
  return (
    <FilterGridProvider
      locale={ORDERS_LOCALE}
      currency="ZAR"
      messages={ORDER_MESSAGES}
      def={ORDERS_GRID_DEF}
      server={server}
      initialState={{ query: readGridQuery(ORDERS_GRID_DEF, queryString) }}
      initialPage={initialPage}
    >
      {children}
    </FilterGridProvider>
  );
}
