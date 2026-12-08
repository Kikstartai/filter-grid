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
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/react/alert-dialog";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { useState } from "react";

interface BulkActionProps {
  def: BaseGridDef;
}

function describeSelection(def: BaseGridDef, selection: RowSelection): string {
  if (selection.type === "rows") {
    const count = selection.ids.length;
    return `${count} ${count === 1 ? "row" : "rows"} by id`;
  }
  if (selection.type === "matching") {
    const filters = encodeQuery(def, selection.query).toString();
    return `every row matching "${filters}"`;
  }
  return "no rows";
}

function BulkAction({ def }: BulkActionProps) {
  const selection = useRowSelection();
  const { clearSelection } = useFilterGridActions();
  const [target, setTarget] = useState<string | null>(null);
  return (
    <>
      <Menu onAction={() => setTarget(describeSelection(def, selection))}>
        <MenuTrigger data-bulk-action data-selection-type={selection.type}>
          Bulk actions
        </MenuTrigger>
        <MenuContent align="start">
          <MenuItem value="archive" data-bulk-archive>
            Archive
          </MenuItem>
        </MenuContent>
      </Menu>
      <AlertDialog
        open={target !== null}
        onOpenChange={(open) => {
          if (!open) {
            setTarget(null);
            clearSelection();
          }
        }}
      >
        <AlertDialogBackdrop />
        <AlertDialogContent data-demo-action>
          <div data-slot="stack">
            <AlertDialogTitle>This is a demo action</AlertDialogTitle>
            <AlertDialogDescription>
              Nothing was archived. An application would archive {target} here;
              the demo only clears the selection.
            </AlertDialogDescription>
          </div>
          <div data-slot="row">
            <AlertDialogClose data-variant="solid">OK</AlertDialogClose>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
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
    selectionActions: <BulkAction def={def} />,
  };
}
