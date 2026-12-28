"use client";

import { useState, type ReactNode } from "react";

import { FilterGridProvider } from "@kikstart/filter-grid-react";
import { GridView } from "@kikstart/filter-grid-react/ui";

import { CardDefProvider } from "@/lib/demo-card";
import { DemoGrid } from "@/lib/demo-grid";

import { listTaskRows, TASK_TRANSITIONS } from "../tasks/tasks-grid-def";
import { TASK_VIEWS } from "../tasks/ui/tasks-view-types";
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

function FeaturesTable() {
  return (
    <DemoGrid
      def={FEATURES_GRID_DEF}
      labelField="title"
      rowNumbers
      cells={FEATURES_CELLS}
    />
  );
}

export function FeaturesView() {
  return (
    <CardDefProvider def={FEATURES_GRID_DEF}>
      <GridView {...TASK_VIEWS} table={FeaturesTable} />
    </CardDefProvider>
  );
}
