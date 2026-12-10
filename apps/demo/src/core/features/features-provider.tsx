"use client";

import { useState, type ReactNode } from "react";

import {
  FilterGridProvider,
  useGridDisplay,
} from "@kikstart/filter-grid-react";

import { DemoGrid } from "@/lib/demo-grid";

import { listTaskRows, TASK_TRANSITIONS } from "../tasks/tasks-grid-def";
import { TaskBoard, TaskCardList } from "../tasks/ui/tasks-layouts";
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
  const layout = useGridDisplay();
  if (layout === "list") {
    return <TaskCardList def={FEATURES_GRID_DEF} cells={FEATURES_CELLS} />;
  }
  if (layout === "board") {
    return <TaskBoard def={FEATURES_GRID_DEF} />;
  }
  return (
    <DemoGrid
      def={FEATURES_GRID_DEF}
      labelField="title"
      rowNumbers
      cells={FEATURES_CELLS}
    />
  );
}
