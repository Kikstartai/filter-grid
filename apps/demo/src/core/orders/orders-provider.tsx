"use client";

import type { ReactNode } from "react";

import {
  encodeQuery,
  readGridQuery,
  type GridFunctions,
  type PageResult,
  type RowsAnswer,
  type RowsRequest,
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

function toRowsParams({
  limit,
  includeCount,
  includeTotals,
  ...query
}: RowsRequest): URLSearchParams {
  const params = encodeQuery(ORDERS_GRID_DEF, query);
  params.set("limit", String(limit));
  if (includeCount) {
    params.set("count", "1");
  }
  if (includeTotals) {
    params.set("totals", "1");
  }
  return params;
}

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
        toRowsParams(request),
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
