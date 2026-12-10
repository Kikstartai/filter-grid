"use client";

import { useState, type ReactNode } from "react";

import { readGridQuery, type GridFunctions } from "@kikstart/filter-grid";
import { createPostgrestSource } from "@kikstart/filter-grid-postgrest";
import { FilterGridProvider } from "@kikstart/filter-grid-react";

import { createBrowserDataApiClient } from "@/lib/data-api-browser";

import { exportOrders } from "./orders-export";
import { ORDER_MESSAGES } from "./orders-messages";
import {
  ORDERS_GRID_DEF,
  ORDERS_LANES,
  ORDERS_MOVE_FUNCTION,
  ORDERS_RELATION,
  ORDERS_TRANSITIONS,
} from "./orders-grid-def";

const ORDERS_LOCALE = "en-ZA";

function createOrdersFunctions(): GridFunctions {
  const source = createPostgrestSource(
    ORDERS_GRID_DEF,
    createBrowserDataApiClient(),
    {
      relation: ORDERS_RELATION,
      lanes: ORDERS_LANES,
      changeLane: { rpc: ORDERS_MOVE_FUNCTION },
      reorderRow: { rpc: ORDERS_MOVE_FUNCTION },
      transitions: ORDERS_TRANSITIONS,
      lookups: {
        customer_id: {
          relation: "order_customers",
          value: "value",
          label: "label",
        },
        assignee: {
          relation: "order_assignees",
          value: "value",
          label: "label",
        },
      },
    },
  );
  return { ...source, export: exportOrders };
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
      initialState={{ query: readGridQuery(ORDERS_GRID_DEF, queryString) }}
    >
      {children}
    </FilterGridProvider>
  );
}
