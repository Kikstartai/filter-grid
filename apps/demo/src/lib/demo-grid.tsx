"use client";

import type { BaseGridDef } from "@kikstart/filter-grid";
import { useGridLayout } from "@kikstart/filter-grid-react";
import { useState } from "react";

import {
  DataGrid,
  ExportButton,
  type GridCells,
} from "@kikstart/filter-grid-react/ui";

import { createDemoRowFeatures } from "./demo-row-features";

interface DemoGridProps {
  def: BaseGridDef;
  labelField: string;
  rowNumbers?: boolean;
  cells?: GridCells;
}

export function DemoGrid({
  def,
  labelField,
  rowNumbers,
  cells,
}: DemoGridProps) {
  const [note, setNote] = useState("");
  const { selectionActions, ...features } = createDemoRowFeatures(
    def,
    labelField,
    setNote,
  );
  return (
    <DataGrid.Root {...features} rowNumbers={rowNumbers} cells={cells}>
      <DataGrid.Toolbar>
        <DataGrid.Status />
        <output className="grid-note" data-grid-note>
          {note}
        </output>
      </DataGrid.Toolbar>
      <DataGrid.Selection>{selectionActions}</DataGrid.Selection>
      <DataGrid.Body />
    </DataGrid.Root>
  );
}

export function GridTools() {
  const layout = useGridLayout();
  if (layout !== "table") {
    return null;
  }
  return (
    <div className="grid-tools">
      <DataGrid.ColumnsMenu />
      <ExportButton />
    </div>
  );
}
