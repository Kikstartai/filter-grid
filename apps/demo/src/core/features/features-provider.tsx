"use client";

import { useState, type ReactNode } from "react";

import { createMemorySource } from "@kikstart/filter-grid/memory";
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
  const [source] = useState(() =>
    createMemorySource(FEATURES_GRID_DEF, listTaskRows()),
  );
  return (
    <FilterGridMessagesProvider locale="en-US" currency="USD">
      <FilterGridProvider def={FEATURES_GRID_DEF} source={source}>
        {children}
      </FilterGridProvider>
    </FilterGridMessagesProvider>
  );
}

export function FeaturesView() {
  return <TasksLayouts def={FEATURES_GRID_DEF} cells={FEATURES_CELLS} />;
}
