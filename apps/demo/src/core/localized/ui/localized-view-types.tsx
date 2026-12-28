"use client";

import type { BaseGridDef } from "@kikstart/filter-grid";
import { DataGrid, GridView } from "@kikstart/filter-grid-react/ui";

import { CardDefProvider } from "@/lib/demo-card";

import { TASK_VIEWS } from "../../tasks/ui/tasks-view-types";

interface LocalizedViewTypesProps {
  def: BaseGridDef;
}

function LocalizedTable() {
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

export function LocalizedViewTypes({ def }: LocalizedViewTypesProps) {
  return (
    <CardDefProvider def={def}>
      <GridView {...TASK_VIEWS} table={LocalizedTable} />
    </CardDefProvider>
  );
}
