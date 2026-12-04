"use client";

import { useState, type ReactNode } from "react";

import { createPostgrestSource } from "@kikstart/filter-grid-postgrest";
import { FilterGridProvider } from "@kikstart/filter-grid-react";
import { FilterGridMessagesProvider } from "@kikstart/filter-grid-react/components";

import { createBrowserDataApiClient } from "@/lib/data-api-browser";

import { ORDER_MESSAGES } from "./orders-messages";
import { ORDERS_GRID_DEF, ORDERS_RELATION } from "./orders-grid-def";

const ORDERS_LOCALE = "en-ZA";

// The grid reads the orders view through the Neon Data API as the anonymous role, which may read it and call the two move functions; it is given no saveEdits, so it offers no Edit mode.
function createOrdersFunctions() {
  return createPostgrestSource(ORDERS_GRID_DEF, createBrowserDataApiClient(), {
    relation: ORDERS_RELATION,
    changeLane: { rpc: "move_order_lane" },
    reorderRow: { rpc: "move_order_rank" },
    transitions: {
      relation: "order_status_transitions",
      from: "from_code",
      to: "to_code",
    },
    lookups: {
      customer_id: {
        relation: "order_customers",
        value: "value",
        label: "label",
        order: "seq",
      },
    },
  });
}

interface OrdersQueryProviderProps {
  children: ReactNode;
}

export function OrdersQueryProvider({ children }: OrdersQueryProviderProps) {
  const [server] = useState(createOrdersFunctions);
  return (
    <FilterGridMessagesProvider
      locale={ORDERS_LOCALE}
      currency="ZAR"
      messages={ORDER_MESSAGES}
    >
      <FilterGridProvider def={ORDERS_GRID_DEF} server={server}>
        {children}
      </FilterGridProvider>
    </FilterGridMessagesProvider>
  );
}
