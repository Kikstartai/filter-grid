"use client";

import {
  RowPanelField,
  type RowPanelBodyProps,
} from "@kikstart/filter-grid-react/ui";

import { DemoPanelGroup } from "@/lib/demo-panel-group";

export function EditingPanelBody({ row }: RowPanelBodyProps) {
  return (
    <div className="demo-panel-body" data-editing-body={String(row.id)}>
      <DemoPanelGroup label="Task">
        <RowPanelField field="number" />
        <RowPanelField field="title" />
        <RowPanelField field="status" />
        <RowPanelField field="owner" />
      </DemoPanelGroup>
      <DemoPanelGroup label="Effort">
        <RowPanelField field="points" />
        <RowPanelField field="ratio" />
        <RowPanelField field="budget" />
        <RowPanelField field="done" />
        <RowPanelField field="due_on" />
        <RowPanelField field="seen_at" />
      </DemoPanelGroup>
      <DemoPanelGroup label="Notes">
        <RowPanelField field="tags" />
        <RowPanelField field="note" />
      </DemoPanelGroup>
    </div>
  );
}
