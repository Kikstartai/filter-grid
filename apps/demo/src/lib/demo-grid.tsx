"use client";

import { useState } from "react";

import type { GridDef } from "@kikstart/query-grid-react/components";
import { DataGrid, ExportButton } from "@kikstart/query-grid-react/ui";

import { createDemoRowFeatures } from "./demo-row-features";

interface DemoGridProps {
  def: GridDef;
  labelField: string;
  rowNumbers?: boolean;
}

export function DemoGrid({ def, labelField, rowNumbers }: DemoGridProps) {
  const [note, setNote] = useState("");
  const { selectionActions, ...features } = createDemoRowFeatures(
    def,
    labelField,
    setNote,
  );
  return (
    <DataGrid.Root {...features} rowNumbers={rowNumbers}>
      <DataGrid.Toolbar>
        <DataGrid.Status />
        <output className="grid-note" data-grid-note>
          {note}
        </output>
        <ExportButton />
        <DataGrid.ColumnsMenu />
      </DataGrid.Toolbar>
      <DataGrid.Selection>{selectionActions}</DataGrid.Selection>
      <DataGrid.Body />
    </DataGrid.Root>
  );
}
