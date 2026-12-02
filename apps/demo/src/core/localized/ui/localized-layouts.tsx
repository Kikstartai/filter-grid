"use client";

import { DataGrid, ExportButton } from "@kikstart/filter-grid-react/ui";

import { TaskLayouts } from "../../tasks/ui/tasks-layouts";

export function LocalizedLayouts() {
  return (
    <TaskLayouts>
      <DataGrid.Root>
        <DataGrid.Toolbar>
          <DataGrid.Status />
          <ExportButton />
          <DataGrid.ColumnsMenu />
        </DataGrid.Toolbar>
        <DataGrid.Selection />
        <DataGrid.Body />
      </DataGrid.Root>
    </TaskLayouts>
  );
}
