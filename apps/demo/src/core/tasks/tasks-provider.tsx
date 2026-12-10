"use client";

import { useState, type ReactNode } from "react";

import { FilterGridProvider } from "@kikstart/filter-grid-react";

import {
  listTaskRows,
  TASK_TRANSITIONS,
  TASKS_GRID_DEF,
} from "./tasks-grid-def";

interface TasksQueryProviderProps {
  children: ReactNode;
}

export function TasksQueryProvider({ children }: TasksQueryProviderProps) {
  const [rows] = useState(listTaskRows);
  return (
    <FilterGridProvider
      locale="en-US"
      currency="USD"
      def={TASKS_GRID_DEF}
      rows={rows}
      transitions={TASK_TRANSITIONS}
    >
      {children}
    </FilterGridProvider>
  );
}
