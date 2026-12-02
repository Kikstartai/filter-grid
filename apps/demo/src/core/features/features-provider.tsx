"use client";

import { useState, type ReactNode } from "react";

import { FilterGridProvider } from "@kikstart/filter-grid-react";
import { FilterGridMessagesProvider } from "@kikstart/filter-grid-react/components";

import { listTaskRows } from "../tasks/tasks-grid-def";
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
    <FilterGridMessagesProvider locale="en-US" currency="USD">
      <FilterGridProvider def={FEATURES_GRID_DEF} rows={rows}>
        {children}
      </FilterGridProvider>
    </FilterGridMessagesProvider>
  );
}

export function FeaturesView() {
  return <TasksLayouts def={FEATURES_GRID_DEF} cells={FEATURES_CELLS} />;
}
