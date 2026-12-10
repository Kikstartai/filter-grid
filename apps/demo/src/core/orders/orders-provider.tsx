"use client";

import { useState, type ReactNode } from "react";

import type { GridFunctions } from "@kikstart/filter-grid";
import {
  dataApiCount,
  dataApiGroups,
  dataApiLaneCounts,
  dataApiLanes,
  dataApiMoveRows,
  dataApiOptions,
  dataApiPaginate,
  dataApiRow,
  dataApiTotals,
  dataApiTransitions,
} from "@/lib/grid-postgrest";
import { FilterGridProvider } from "@kikstart/filter-grid-react";

import { createBrowserDataApiClient } from "@/lib/data-api-browser";

import { exportOrders } from "./orders-export";
import { ORDER_MESSAGES } from "./orders-messages";
import {
  ORDERS_GRID_DEF,
  ORDERS_MOVE_FUNCTION,
  ORDERS_PAGINATION,
} from "./orders-grid-def";

const ORDERS_LOCALE = "en-ZA";

function createOrdersFunctions(): GridFunctions {
  const dataApi = createBrowserDataApiClient();
  return {
    rows: (request, signal) =>
      dataApiPaginate(dataApi, ORDERS_PAGINATION, request, signal),
    row: (key, signal) => dataApiRow(dataApi, ORDERS_PAGINATION, key, signal),
    count: (query, signal) =>
      dataApiCount(dataApi, ORDERS_PAGINATION, query, signal),
    totals: (query, signal) =>
      dataApiTotals(dataApi, ORDERS_PAGINATION, query, signal),
    groups: (query, signal) =>
      dataApiGroups(dataApi, ORDERS_PAGINATION, query, signal),
    laneCounts: (request, signal) =>
      dataApiLaneCounts(dataApi, ORDERS_PAGINATION, request, signal),
    laneRows: (request, signal) =>
      dataApiLanes(dataApi, ORDERS_PAGINATION, request, signal),
    options: (field, search, signal) =>
      dataApiOptions(dataApi, ORDERS_PAGINATION, field, search, signal),
    transitions: (signal) =>
      dataApiTransitions(dataApi, ORDERS_PAGINATION, signal),
    changeLane: (writes) =>
      dataApiMoveRows(dataApi, ORDERS_MOVE_FUNCTION, ORDERS_PAGINATION, writes),
    reorderRow: (writes) =>
      dataApiMoveRows(dataApi, ORDERS_MOVE_FUNCTION, ORDERS_PAGINATION, writes),
    export: exportOrders,
  };
}

interface OrdersQueryProviderProps {
  queryString: string;
  children: ReactNode;
}

export function OrdersQueryProvider({
  queryString,
  children,
}: OrdersQueryProviderProps) {
  const [server] = useState(createOrdersFunctions);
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
