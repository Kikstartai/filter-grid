"use client";

import type { ReactNode } from "react";

import {
  readGridQuery,
  lanesQueryToSearchParams,
  rowsQueryToSearchParams,
  type GridFunctions,
  optionsQueryToSearchParams,
} from "@kikstart/filter-grid";
import { FilterGridProvider } from "@kikstart/filter-grid-react";

import { moveOrders } from "./orders-actions";
import { exportOrders } from "./orders-export";
import { ORDER_MESSAGES } from "./orders-messages";
import { ORDERS_GRID_DEF } from "./orders-grid-def";

const ORDERS_LOCALE = "en-ZA";

const ORDERS_FUNCTIONS: GridFunctions = {
  getRows: async (query, signal) => {
    const response = await fetch(
      `/api/orders/rows?${rowsQueryToSearchParams(query)}`,
      { signal },
    );
    return response.json();
  },
  getLanes: async (query, signal) => {
    const response = await fetch(
      `/api/orders/lanes?${lanesQueryToSearchParams(query)}`,
      { signal },
    );
    return response.json();
  },
  getOptions: async (field, search, signal) => {
    const response = await fetch(
      `/api/orders/options?${optionsQueryToSearchParams({ field, search })}`,
      { signal },
    );
    return response.json();
  },
  getRow: async (key, signal) => {
    const response = await fetch(
      `/api/orders/row?${new URLSearchParams({ key })}`,
      { signal },
    );
    return response.json();
  },
  export: exportOrders,
  moveRow: moveOrders,
};

interface OrdersQueryProviderProps {
  queryString: string;
  children: ReactNode;
}

export function OrdersQueryProvider({
  queryString,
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
    >
      {children}
    </FilterGridProvider>
  );
}
