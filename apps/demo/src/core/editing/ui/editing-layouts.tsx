"use client";

import { useState } from "react";

import { useGridLayout } from "@kikstart/filter-grid-react";
import { EditableDataGrid, EditButton } from "@kikstart/filter-grid-react/edit";
import { DataGrid } from "@kikstart/filter-grid-react/ui";
import { Button } from "@ui-sdk/react/button";

import { DemoCardList } from "@/lib/demo-card-list";

import { changeFirstTitle, useEditingSource } from "../editing-provider";

function ChangeElsewhere() {
  const source = useEditingSource();
  const [changed, setChanged] = useState("");
  return (
    <div className="editing-aside">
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
  return (
    <div className="editing-main">
      <ChangeElsewhere />
      <EditableDataGrid rowNumbers>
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
