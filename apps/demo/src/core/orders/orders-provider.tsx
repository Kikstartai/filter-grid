"use client";

import type { ReactNode } from "react";

import { createHttpSource } from "@kikstart/filter-grid/http";
import { FilterGridProvider } from "@kikstart/filter-grid-react";
import { FilterGridMessagesProvider } from "@kikstart/filter-grid-react/components";

import { ORDERS_API, ORDERS_GRID_DEF } from "./orders-grid-def";

const ORDERS_LOCALE = "en-ZA";
const ORDERS_SOURCE = createHttpSource(ORDERS_GRID_DEF, ORDERS_API);

interface OrdersQueryProviderProps {
  children: ReactNode;
}

export function OrdersQueryProvider({ children }: OrdersQueryProviderProps) {
  return (
    <FilterGridMessagesProvider locale={ORDERS_LOCALE} currency="ZAR">
      <FilterGridProvider def={ORDERS_GRID_DEF} source={ORDERS_SOURCE}>
        {children}
      </FilterGridProvider>
    </FilterGridMessagesProvider>
  );
}
