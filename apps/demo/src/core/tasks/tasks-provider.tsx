"use client";

import { useState, type ReactNode } from "react";

import { createMemorySource } from "@kikstart/filter-grid/memory";
import { FilterGridProvider } from "@kikstart/filter-grid-react";
import { FilterGridMessagesProvider } from "@kikstart/filter-grid-react/components";

import { listTaskRows, TASKS_GRID_DEF } from "./tasks-grid-def";

interface TasksQueryProviderProps {
  children: ReactNode;
}

export function TasksQueryProvider({ children }: TasksQueryProviderProps) {
  const [source] = useState(() =>
    createMemorySource(TASKS_GRID_DEF, listTaskRows()),
  );
  return (
    <FilterGridMessagesProvider locale="en-US" currency="USD">
      <FilterGridProvider def={TASKS_GRID_DEF} source={source}>
        {children}
      </FilterGridProvider>
    </FilterGridMessagesProvider>
  );
}
