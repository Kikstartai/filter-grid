"use client";

import { useState } from "react";

import { useGridView } from "@kikstart/query-grid-react";
import { EditableDataGrid, EditButton } from "@kikstart/query-grid-react/edit";
import { DataGrid } from "@kikstart/query-grid-react/ui";
import { Button } from "@ui-sdk/react/button";

import { DemoCardList } from "@/lib/demo-card-list";

import { changeFirstTitle, useEditingSource } from "../editing-provider";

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
      <output className="grid-note" data-changed-elsewhere>
        {changed === "" ? "" : `Task 1 is now “${changed}” in the source.`}
      </output>
    </>
  );
}

export function EditingView() {
  const view = useGridView();
  if (view === "list") {
    return (
      <DemoCardList titleField="title" badgeField="status" maxColumns={2} />
    );
  }
  return (
    <EditableDataGrid rowNumbers>
      <DataGrid.Toolbar>
        <DataGrid.Status />
        <ChangeElsewhere />
        <EditButton />
        <DataGrid.ColumnsMenu />
      </DataGrid.Toolbar>
      <DataGrid.Selection />
      <DataGrid.Body />
    </EditableDataGrid>
  );
}
