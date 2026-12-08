"use client";

import { useState } from "react";

import type { GridRow } from "@kikstart/filter-grid";
import { useGridLayout } from "@kikstart/filter-grid-react";
import {
  EditableDataGrid,
  EditableRowPanel,
  EditButton,
} from "@kikstart/filter-grid-react/edit";
import { DataGrid, RowPanelLayout } from "@kikstart/filter-grid-react/ui";
import { Button } from "@ui-sdk/react/button";
import { MenuItem } from "@ui-sdk/react/menu";

import { DemoCardList } from "@/lib/demo-card-list";

import { TASK_FORM_MESSAGES } from "../editing-messages";
import {
  changeFirstTitle,
  useEditingSource,
  useSaveCount,
} from "../editing-provider";
import { TaskForm } from "./task-form";

function ChangeElsewhere() {
  const source = useEditingSource();
  const [changed, setChanged] = useState("");
  return (
    <>
      <Button
        data-change-elsewhere
        onClick={() => {
          void changeFirstTitle(source).then(setChanged);
        }}
      >
        Change a cell elsewhere
      </Button>
      <output className="editing-note" data-changed-elsewhere>
        {changed === "" ? "" : `Task 1 is now “${changed}” in the source.`}
      </output>
    </>
  );
}

function SaveCount() {
  const count = useSaveCount();
  return (
    <output className="editing-note" data-save-count={count}>
      {count === 1 ? "1 save sent" : `${count} saves sent`}
    </output>
  );
}

interface OpenForm {
  row: GridRow | null;
}

function TaskRowActions() {
  return <MenuItem value="edit">{TASK_FORM_MESSAGES.editAction}</MenuItem>;
}

function TaskGrid() {
  const [form, setForm] = useState<OpenForm | null>(null);
  return (
    <div className="editing-main">
      <div className="editing-aside">
        <Button data-new-row onClick={() => setForm({ row: null })}>
          {TASK_FORM_MESSAGES.newRow}
        </Button>
        <ChangeElsewhere />
        <SaveCount />
      </div>
      {form && <TaskForm row={form.row} onClose={() => setForm(null)} />}
      <EditableDataGrid
        rowNumbers
        rowActions={TaskRowActions}
        onRowAction={(_value: string, row: GridRow) => setForm({ row })}
      >
        <DataGrid.Toolbar>
          <DataGrid.Status />
          <EditButton />
          <DataGrid.ColumnsMenu />
        </DataGrid.Toolbar>
        <DataGrid.Selection />
        <DataGrid.Body />
      </EditableDataGrid>
    </div>
  );
}

export function EditingLayouts() {
  return (
    <EditableRowPanel titleField="title">
      <RowPanelLayout>
        <EditingLayout />
      </RowPanelLayout>
    </EditableRowPanel>
  );
}

function EditingLayout() {
  const layout = useGridLayout();
  if (layout === "list") {
    return (
      <DemoCardList titleField="title" badgeField="status" maxColumns={2} />
    );
  }
  return <TaskGrid />;
}
