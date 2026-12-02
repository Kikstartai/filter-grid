"use client";

import { useState, type ReactNode } from "react";

import { FilterGridProvider } from "@kikstart/filter-grid-react";
import { FilterGridMessagesProvider } from "@kikstart/filter-grid-react/components";

import { listFieldFilters } from "@/lib/grid-defs";

import {
  listTaskRows,
  TASK_FILTER_FIELDS,
  TASKS_GRID_DEF,
} from "./tasks-grid-def";

const TASK_FILTERS = listFieldFilters(TASKS_GRID_DEF, TASK_FILTER_FIELDS);

interface TasksQueryProviderProps {
  children: ReactNode;
}

export function TasksQueryProvider({ children }: TasksQueryProviderProps) {
  const [rows] = useState(listTaskRows);
  return (
    <FilterGridMessagesProvider locale="en-US" currency="USD">
      <FilterGridProvider
        def={TASKS_GRID_DEF}
        rows={rows}
        filters={TASK_FILTERS}
      >
        {children}
      </FilterGridProvider>
    </FilterGridMessagesProvider>
  );
}
