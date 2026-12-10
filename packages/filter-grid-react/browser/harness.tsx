import { useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Button } from "@ui-sdk/react/button";

import { defaultQuery, type GridDisplay } from "@kikstart/filter-grid";
import {
  createMemorySource,
  type MemoryFunctions,
} from "@kikstart/filter-grid/memory";

import { EditableDataGrid, EditButton } from "../src/edit/index.ts";
import { FilterGridProvider, useGridDisplay } from "../src/index.ts";
import {
  CardList,
  CountDisplay,
  DataGrid,
  FilterBar,
  FilterPills,
  FilterSidebar,
  FilterSidebarLayout,
  FilterSidebarToggle,
  GroupMenu,
  LayoutSwitch,
  SearchFilter,
  SortMenu,
  StatusBoard,
} from "../src/ui/index.ts";
import {
  EDITABLE_FIELDS,
  HARNESS_GRID_DEF,
  listHarnessRows,
  TRANSITIONS,
} from "./fixture.ts";

interface WorkspaceProps {
  children: ReactNode;
}

interface ReadGridProps {
  display: GridDisplay;
}

interface ChangeElsewhereProps {
  source: MemoryFunctions;
}

const LAYOUTS = [
  { display: "table" as const, label: "Table" },
  { display: "list" as const, label: "List" },
  { display: "board" as const, label: "Board" },
];

function Workspace({ children }: WorkspaceProps) {
  return (
    <main className="harness">
      <header className="harness-head">
        <CountDisplay />
        <LayoutSwitch layouts={LAYOUTS} />
      </header>
      <FilterSidebar defaultOpen={false}>
        <FilterBar>
          <SearchFilter />
          <SortMenu />
          <GroupMenu />
          <FilterSidebarToggle />
        </FilterBar>
        <FilterSidebarLayout>
          <FilterPills />
          <div className="harness-main">{children}</div>
        </FilterSidebarLayout>
      </FilterSidebar>
    </main>
  );
}

function ReadDisplay() {
  const display = useGridDisplay();
  if (display === "list") {
    return <CardList titleField="title" badgeField="status" />;
  }
  if (display === "board") {
    return <StatusBoard titleField="title" detailFields={["team", "points"]} />;
  }
  return <DataGrid rowNumbers />;
}

function ReadGrid({ display }: ReadGridProps) {
  const [rows] = useState(listHarnessRows);
  return (
    <FilterGridProvider
      locale="en-US"
      def={HARNESS_GRID_DEF}
      rows={rows}
      transitions={TRANSITIONS}
      defaultDisplay={display}
    >
      <Workspace>
        <ReadDisplay />
      </Workspace>
    </FilterGridProvider>
  );
}

// Writes to the source directly, as another person's save would, so the grid still shows the value it loaded.
async function changeFirstTitle(source: MemoryFunctions): Promise<string> {
  const page = await source.getRows(
    { ...defaultQuery(HARNESS_GRID_DEF), limit: 1, want: {} },
    new AbortController().signal,
  );
  const [row] = "rows" in page ? page.rows : [];
  const title = `${String(row.title)} (changed elsewhere)`;
  await source.saveEdits([
    { id: String(row.id), field: "title", value: title, expected: row.title },
  ]);
  return title;
}

function ChangeElsewhere({ source }: ChangeElsewhereProps) {
  const [changed, setChanged] = useState("");
  return (
    <div className="harness-aside">
      <Button
        data-change-elsewhere
        onClick={() => {
          void changeFirstTitle(source).then(setChanged);
        }}
      >
        Change a cell elsewhere
      </Button>
      <output data-changed-elsewhere>{changed}</output>
    </div>
  );
}

function EditGrid() {
  const [source] = useState(() =>
    createMemorySource(HARNESS_GRID_DEF, listHarnessRows(), {
      editable: EDITABLE_FIELDS,
    }),
  );
  return (
    <FilterGridProvider
      locale="en-US"
      def={HARNESS_GRID_DEF}
      server={source}
      editable={EDITABLE_FIELDS}
    >
      <Workspace>
        <ChangeElsewhere source={source} />
        <EditableDataGrid rowNumbers>
          <DataGrid.Toolbar>
            <DataGrid.Status />
            <EditButton />
          </DataGrid.Toolbar>
          <DataGrid.Body />
        </EditableDataGrid>
      </Workspace>
    </FilterGridProvider>
  );
}

function Harness() {
  const scenario = location.pathname.replace(/^\//, "");
  if (scenario === "edit") {
    return <EditGrid />;
  }
  if (scenario === "list" || scenario === "board") {
    return <ReadGrid display={scenario} />;
  }
  return <ReadGrid display="table" />;
}

const root = document.getElementById("root");
if (!root) {
  throw new Error("the harness page has no #root");
}
createRoot(root).render(<Harness />);
