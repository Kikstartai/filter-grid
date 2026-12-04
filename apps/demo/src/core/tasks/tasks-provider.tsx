"use client";

import { useState, type ReactNode } from "react";

import { FilterGridProvider } from "@kikstart/filter-grid-react";
import { FilterGridMessagesProvider } from "@kikstart/filter-grid-react/components";

import { listTaskRows, TASKS_GRID_DEF } from "./tasks-grid-def";

interface TasksQueryProviderProps {
  children: ReactNode;
}

export function TasksQueryProvider({ children }: TasksQueryProviderProps) {
  const [rows] = useState(listTaskRows);
  return (
    <FilterGridMessagesProvider locale="en-US" currency="USD">
      <FilterGridProvider def={TASKS_GRID_DEF} rows={rows}>
        {children}
      </FilterGridProvider>
    </FilterGridMessagesProvider>
  );
}
