"use client";

import { useState } from "react";

import type { GridRow } from "@kikstart/filter-grid";
import { useEditMode, useGridLayout } from "@kikstart/filter-grid-react";
import { EditableDataGrid, EditButton } from "@kikstart/filter-grid-react/edit";
import { DataGrid } from "@kikstart/filter-grid-react/ui";
import { Button } from "@ui-sdk/react/button";
import { MenuItem } from "@ui-sdk/react/menu";

import { DemoCardList } from "@/lib/demo-card-list";

import { TASK_FORM_MESSAGES } from "../editing-messages";
import { changeFirstTitle, useEditingSource } from "../editing-provider";
import { TaskForm, type TaskFormTarget } from "./task-form";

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

function TaskRowActions() {
  return <MenuItem value="edit">{TASK_FORM_MESSAGES.editAction}</MenuItem>;
}

function TaskGrid() {
  const [target, setTarget] = useState<TaskFormTarget | null>(null);
  const editing = useEditMode();
  return (
    <div className="editing-main">
      <div className="editing-aside">
        <Button
          data-new-row
          disabled={editing}
          onClick={() => setTarget({ row: null })}
        >
          {TASK_FORM_MESSAGES.newRow}
        </Button>
        <ChangeElsewhere />
      </div>
      <TaskForm target={target} onClose={() => setTarget(null)} />
      <EditableDataGrid
        rowNumbers
        rowActions={editing ? undefined : TaskRowActions}
        onRowAction={(_value: string, row: GridRow) => setTarget({ row })}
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
  const layout = useGridLayout();
  if (layout === "list") {
    return (
      <DemoCardList titleField="title" badgeField="status" maxColumns={2} />
    );
  }
  return <TaskGrid />;
}
