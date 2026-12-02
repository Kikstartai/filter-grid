"use client";

import type { ReactNode } from "react";

import { FilterGridProvider } from "@kikstart/filter-grid-react";
import { FilterGridMessagesProvider } from "@kikstart/filter-grid-react/components";

import { createGridClient } from "@/lib/grid-client";

import { ORDER_MESSAGES } from "./orders-messages";
import { ORDER_FILTERS, ORDER_SORTS } from "./orders-filters";
import { ORDERS_API, ORDERS_GRID_DEF } from "./orders-grid-def";

const ORDERS_LOCALE = "en-ZA";
const ORDERS_FUNCTIONS = createGridClient(ORDERS_GRID_DEF, ORDERS_API);

interface OrdersQueryProviderProps {
  children: ReactNode;
}

export function OrdersQueryProvider({ children }: OrdersQueryProviderProps) {
  return (
    <FilterGridMessagesProvider
      locale={ORDERS_LOCALE}
      currency="ZAR"
      messages={ORDER_MESSAGES}
    >
      <FilterGridProvider
        def={ORDERS_GRID_DEF}
        server={ORDERS_FUNCTIONS}
        filters={ORDER_FILTERS}
        sorts={ORDER_SORTS}
      >
        {children}
      </FilterGridProvider>
    </FilterGridMessagesProvider>
  );
}
