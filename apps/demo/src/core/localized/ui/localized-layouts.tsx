"use client";

import type { BaseGridDef } from "@kikstart/filter-grid";
import { DataGrid } from "@kikstart/filter-grid-react/ui";

import { TaskLayouts } from "../../tasks/ui/tasks-layouts";

interface LocalizedLayoutsProps {
  def: BaseGridDef;
}

export function LocalizedLayouts({ def }: LocalizedLayoutsProps) {
  return (
    <TaskLayouts def={def}>
      <DataGrid.Root>
        <DataGrid.Toolbar>
          <DataGrid.Status />
        </DataGrid.Toolbar>
        <DataGrid.Selection />
        <DataGrid.Body />
      </DataGrid.Root>
    </TaskLayouts>
  );
}
