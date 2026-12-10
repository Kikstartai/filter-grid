"use client";

import { useState, type ReactNode } from "react";

import { FilterGridProvider } from "@kikstart/filter-grid-react";

import { listTaskRows, TASK_TRANSITIONS } from "../tasks/tasks-grid-def";
import { TasksLayouts } from "../tasks/ui/tasks-layouts";
import { FEATURES_CELLS } from "./features-cells";
import { FEATURES_GRID_DEF } from "./features-grid-def";

interface FeaturesQueryProviderProps {
  children: ReactNode;
}

export function FeaturesQueryProvider({
  children,
}: FeaturesQueryProviderProps) {
  const [rows] = useState(listTaskRows);
  return (
    <FilterGridProvider
      locale="en-US"
      currency="USD"
      def={FEATURES_GRID_DEF}
      rows={rows}
      transitions={TASK_TRANSITIONS}
    >
      {children}
    </FilterGridProvider>
  );
}

export function FeaturesView() {
  return <TasksLayouts def={FEATURES_GRID_DEF} cells={FEATURES_CELLS} />;
}
