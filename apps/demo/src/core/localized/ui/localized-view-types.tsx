"use client";

import type { BaseGridDef } from "@kikstart/filter-grid";
import { useGridDisplay } from "@kikstart/filter-grid-react";
import { DataGrid } from "@kikstart/filter-grid-react/ui";

import { TaskBoard, TaskCardList } from "../../tasks/ui/tasks-layouts";

interface LocalizedLayoutsProps {
  def: BaseGridDef;
}

export function LocalizedLayouts({ def }: LocalizedLayoutsProps) {
  const layout = useGridDisplay();
  if (layout === "list") {
    return <TaskCardList def={def} />;
  }
  if (layout === "board") {
    return <TaskBoard def={def} />;
  }
  return (
    <DataGrid.Root>
      <DataGrid.Toolbar>
        <DataGrid.Status />
        <DataGrid.Selection />
      </DataGrid.Toolbar>
      <DataGrid.Body />
    </DataGrid.Root>
  );
}
