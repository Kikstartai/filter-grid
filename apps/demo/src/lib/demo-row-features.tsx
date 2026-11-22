"use client";

import { encodeQuery, readRowKey, type GridRow } from "@kikstart/query-grid";
import {
  useQueryGridActions,
  useRowSelection,
  type RowSelection,
} from "@kikstart/query-grid-react";
import type { GridDef } from "@kikstart/query-grid-react/components";
import { Button } from "@ui-sdk/react/button";
import { MenuItem } from "@ui-sdk/react/menu";

interface BulkActionProps {
  def: GridDef;
  onDone: (note: string) => void;
}

function describeSelection(def: GridDef, selection: RowSelection): string {
  if (selection.kind === "rows") {
    return `Bulk action on ${selection.ids.length} rows by id`;
  }
  if (selection.kind === "matching") {
    const filters = encodeQuery(def, selection.query).toString();
    return `Bulk action on every row matching "${filters}"`;
  }
  return "Nothing selected";
}

export function BulkAction({ def, onDone }: BulkActionProps) {
  const selection = useRowSelection();
  const { clearSelection } = useQueryGridActions();
  return (
    <Button
      data-bulk-action
      data-selection-kind={selection.kind}
      onClick={() => {
        onDone(describeSelection(def, selection));
        clearSelection();
      }}
    >
      Bulk action
    </Button>
  );
}

export function RowMenuItems() {
  return (
    <>
      <MenuItem value="open">Open</MenuItem>
      <MenuItem value="duplicate">Duplicate</MenuItem>
    </>
  );
}

export function useDemoRowFeatures(
  def: GridDef,
  labelField: string,
  setNote: (note: string) => void,
) {
  const labelOf = (row: GridRow) =>
    String(row[labelField] ?? readRowKey(def, row));
  return {
    rowLabel: labelOf,
    onRowOpen: (row: GridRow) => setNote(`Opened ${labelOf(row)}`),
    rowActions: RowMenuItems,
    onRowAction: (value: string, row: GridRow) =>
      setNote(`${value}: ${labelOf(row)}`),
    selectionActions: <BulkAction def={def} onDone={setNote} />,
  };
}
