"use client";

import type { BaseGridDef } from "@kikstart/filter-grid";
import { useGridViewType } from "@kikstart/filter-grid-react";
import { DataGrid } from "@kikstart/filter-grid-react/ui";

import { TaskBoard, TaskCardList } from "../../tasks/ui/tasks-view-types";

interface LocalizedViewTypesProps {
  def: BaseGridDef;
}

export function LocalizedViewTypes({ def }: LocalizedViewTypesProps) {
  const viewType = useGridViewType();
  if (viewType === "list") {
    return <TaskCardList def={def} />;
  }
  if (viewType === "board") {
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
