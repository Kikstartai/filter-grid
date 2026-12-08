"use client";

import {
  encodeQuery,
  readRowKey,
  type GridRow,
  type BaseGridDef,
} from "@kikstart/filter-grid";
import {
  useFilterGridActions,
  useRowSelection,
  type RowSelection,
} from "@kikstart/filter-grid-react";
import { Button } from "@ui-sdk/react/button";
import { MenuItem } from "@ui-sdk/react/menu";

interface BulkActionProps {
  def: BaseGridDef;
  onDone: (note: string) => void;
}

function describeSelection(def: BaseGridDef, selection: RowSelection): string {
  if (selection.type === "rows") {
    return `Bulk action on ${selection.ids.length} rows by id`;
  }
  if (selection.type === "matching") {
    const filters = encodeQuery(def, selection.query).toString();
    return `Bulk action on every row matching "${filters}"`;
  }
  return "Nothing selected";
}

function BulkAction({ def, onDone }: BulkActionProps) {
  const selection = useRowSelection();
  const { clearSelection } = useFilterGridActions();
  return (
    <Button
      data-bulk-action
      data-selection-type={selection.type}
      onClick={() => {
        onDone(describeSelection(def, selection));
        clearSelection();
      }}
    >
      Bulk action
    </Button>
  );
}

function RowMenuItems() {
  return (
    <>
      <MenuItem value="open">Open</MenuItem>
      <MenuItem value="duplicate">Duplicate</MenuItem>
    </>
  );
}

interface DemoRowLinks {
  rowHref: (row: GridRow) => string;
  navigate: (href: string) => void;
}

export function createDemoRowFeatures(
  def: BaseGridDef,
  labelField: string,
  setNote: (note: string) => void,
  links?: DemoRowLinks,
) {
  const labelOf = (row: GridRow) =>
    String(row[labelField] ?? readRowKey(def, row));
  return {
    rowLabel: labelOf,
    rowHref: links?.rowHref,
    onRowOpen: links
      ? undefined
      : (row: GridRow) => setNote(`Opened ${labelOf(row)}`),
    rowActions: RowMenuItems,
    onRowAction: (value: string, row: GridRow) => {
      if (links && value === "open") {
        links.navigate(links.rowHref(row));
        return;
      }
      setNote(`${value}: ${labelOf(row)}`);
    },
    selectionActions: <BulkAction def={def} onDone={setNote} />,
  };
}
