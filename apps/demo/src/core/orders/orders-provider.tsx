"use client";

import type { ReactNode } from "react";

import type { GridFunctions } from "@kikstart/filter-grid";
import { FilterGridProvider } from "@kikstart/filter-grid-react";
import { FilterGridMessagesProvider } from "@kikstart/filter-grid-react/components";

import { createGridClient } from "@/lib/grid-client";

import { ORDER_MESSAGES } from "./orders-messages";
import { ORDER_FILTERS } from "./orders-filters";
import { ORDERS_API, ORDERS_GRID_DEF } from "./orders-grid-def";

const ORDERS_LOCALE = "en-ZA";
// The orders route serves no edits, so the grid is given no saveEdits and offers no Edit mode.
const ORDERS_FUNCTIONS: GridFunctions = {
  ...createGridClient(ORDERS_GRID_DEF, ORDERS_API),
  saveEdits: undefined,
};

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
      >
        {children}
      </FilterGridProvider>
    </FilterGridMessagesProvider>
  );
}
