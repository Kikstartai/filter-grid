"use client";

import type { ReactNode } from "react";

import type { GridFunctions } from "@kikstart/filter-grid";
import {
  dataApiLanes,
  dataApiMoveRows,
  dataApiOptions,
  dataApiRow,
  dataApiRows,
} from "@/lib/grid-postgrest";
import { FilterGridProvider } from "@kikstart/filter-grid-react";

import { useDataApi } from "@/lib/data-api-browser";

import { exportOrders } from "./orders-export";
import { ORDER_MESSAGES } from "./orders-messages";
import {
  ORDERS_GRID_DEF,
  ORDERS_LANES,
  ORDERS_LOOKUPS,
  ORDERS_MOVE_FUNCTION,
  ORDERS_RELATION,
} from "./orders-grid-def";

const ORDERS_LOCALE = "en-ZA";

interface OrdersQueryProviderProps {
  queryString: string;
  children: ReactNode;
}

export function OrdersQueryProvider({
  queryString,
  children,
}: OrdersQueryProviderProps) {
  const dataApi = useDataApi();
  const server: GridFunctions = {
    getRows: (request, signal) =>
      dataApiRows(dataApi, ORDERS_RELATION, ORDERS_GRID_DEF, request, signal),
    getLanes: (request, signal) =>
      dataApiLanes(
        dataApi,
        ORDERS_RELATION,
        ORDERS_GRID_DEF,
        ORDERS_LANES,
        request,
        signal,
      ),
    getOptions: (field, search, signal) =>
      dataApiOptions(
        dataApi,
        ORDERS_RELATION,
        ORDERS_GRID_DEF,
        ORDERS_LOOKUPS,
        field,
        search,
        signal,
      ),
    getRow: (key, signal) =>
      dataApiRow(dataApi, ORDERS_RELATION, ORDERS_GRID_DEF, key, signal),
    export: exportOrders,
    changeLane: (writes) =>
      dataApiMoveRows(dataApi, ORDERS_MOVE_FUNCTION, ORDERS_GRID_DEF, writes),
    reorderRow: (writes) =>
      dataApiMoveRows(dataApi, ORDERS_MOVE_FUNCTION, ORDERS_GRID_DEF, writes),
  };
  return (
    <FilterGridProvider
      locale={ORDERS_LOCALE}
      currency="ZAR"
      messages={ORDER_MESSAGES}
      def={ORDERS_GRID_DEF}
      server={server}
      queryString={queryString}
    >
      {children}
    </FilterGridProvider>
  );
}
