"use client";

import { useState } from "react";

import type { GridRow } from "@kikstart/filter-grid";
import {
  EditableDataGrid,
  EditableRowPanel,
  EditButton,
} from "@kikstart/filter-grid-react/edit";
import {
  DataGrid,
  GridView,
  RowList,
  RowPanelLayout,
} from "@kikstart/filter-grid-react/ui";
import { Button } from "@ui-sdk/react/button";
import { MenuItem } from "@ui-sdk/react/menu";

import { CardDefProvider } from "@/lib/demo-card";
import { DemoCardList } from "@/lib/demo-card-list";

import { EDITING_GRID_DEF } from "../editing-grid-def";
import { TASK_FORM_MESSAGES } from "../editing-messages";
import {
  changeFirstTitle,
  useEditingSource,
  useSaveCount,
} from "../editing-provider";
import { EditingCard } from "./editing-card";
import { EditingPanelBody } from "./editing-panel-body";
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

interface OpenForm {
  row: GridRow | null;
}

function TaskRowActions() {
  return <MenuItem value="edit">{TASK_FORM_MESSAGES.editAction}</MenuItem>;
}

function TaskGrid() {
  const [form, setForm] = useState<OpenForm | null>(null);
  const saveCount = useSaveCount();
  return (
    <div className="editing-main" data-save-count={saveCount}>
      <div className="editing-aside">
        <Button data-new-row onClick={() => setForm({ row: null })}>
          {TASK_FORM_MESSAGES.newRow}
        </Button>
        <ChangeElsewhere />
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
          <DataGrid.Selection />
        </DataGrid.Toolbar>
        <DataGrid.Body />
      </EditableDataGrid>
    </div>
  );
}

function TaskList() {
  return <RowList titleField="title" endFields={["status", "owner"]} />;
}

function TaskCards() {
  return <DemoCardList titleField="title" card={EditingCard} maxColumns={2} />;
}

export function EditingViewTypes() {
  return (
    <CardDefProvider def={EDITING_GRID_DEF}>
      <EditableRowPanel titleField="title" body={EditingPanelBody}>
        <RowPanelLayout>
          <GridView table={TaskGrid} list={TaskList} cards={TaskCards} />
        </RowPanelLayout>
      </EditableRowPanel>
    </CardDefProvider>
  );
}
