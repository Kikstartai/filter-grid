import { useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Button } from "@ui-sdk/react/button";

import { defaultQuery, type GridViewType } from "@kikstart/filter-grid";
import {
  createMemorySource,
  type MemoryFunctions,
} from "@kikstart/filter-grid/memory";

import { EditableDataGrid, EditButton } from "../src/edit/index.ts";
import {
  FilterGridProvider,
  useGridViewType,
  useRowSelection,
} from "../src/index.ts";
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
  ViewTypeSwitch,
  SearchFilter,
  SortMenu,
  StatusBoard,
} from "../src/ui/index.ts";
import {
  EDITABLE_FIELDS,
  HARNESS_GRID_DEF,
  listHarnessRows,
  PAGE_SIZE,
  PAGED_ROW_COUNT,
  TRANSITIONS,
} from "./fixture.ts";

interface WorkspaceProps {
  children: ReactNode;
}

interface ReadGridProps {
  viewType: GridViewType;
}

interface ChangeElsewhereProps {
  source: MemoryFunctions;
}

const VIEW_TYPES = [
  { viewType: "table" as const, label: "Table" },
  { viewType: "list" as const, label: "List" },
  { viewType: "board" as const, label: "Board" },
];

function Workspace({ children }: WorkspaceProps) {
  return (
    <main className="harness">
      <header className="harness-head">
        <CountDisplay />
        <ViewTypeSwitch viewTypes={VIEW_TYPES} />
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
  const viewType = useGridViewType();
  if (viewType === "list") {
    return <CardList titleField="title" badgeField="status" />;
  }
  if (viewType === "board") {
    return <StatusBoard titleField="title" detailFields={["team", "points"]} />;
  }
  return <DataGrid rowNumbers />;
}

function ReadGrid({ viewType }: ReadGridProps) {
  const [rows] = useState(() => listHarnessRows());
  return (
    <FilterGridProvider
      locale="en-US"
      def={HARNESS_GRID_DEF}
      rows={rows}
      transitions={TRANSITIONS}
      defaultViewType={viewType}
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
    { ...defaultQuery(HARNESS_GRID_DEF), limit: 1 },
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

function BulkAction() {
  const selection = useRowSelection();
  const [sent, setSent] = useState("");
  return (
    <>
      <Button
        data-bulk
        onClick={() =>
          setSent(
            selection.type === "rows"
              ? `${selection.ids.length} ids`
              : selection.type,
          )
        }
      >
        Archive
      </Button>
      <output data-bulk-sent={sent} hidden />
    </>
  );
}

function PagedDisplay() {
  const viewType = useGridViewType();
  if (viewType === "list") {
    return (
      <CardList
        titleField="title"
        badgeField="status"
        selectionActions={<BulkAction />}
      />
    );
  }
  return (
    <DataGrid.Root>
      <DataGrid.Toolbar>
        <DataGrid.Status />
        <DataGrid.Selection>
          <BulkAction />
        </DataGrid.Selection>
      </DataGrid.Toolbar>
      <DataGrid.Body />
    </DataGrid.Root>
  );
}

// Pages from a source that takes a moment, so there are more matching rows than loaded ones and each load shows.
function createPagedSource(): MemoryFunctions {
  const memory = createMemorySource(
    HARNESS_GRID_DEF,
    listHarnessRows(PAGED_ROW_COUNT),
  );
  return {
    ...memory,
    getRows: async (request, signal) => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return memory.getRows(request, signal);
    },
  };
}

function PagedGrid({ viewType }: ReadGridProps) {
  const [source] = useState(createPagedSource);
  return (
    <FilterGridProvider
      locale="en-US"
      def={HARNESS_GRID_DEF}
      server={source}
      pageSize={PAGE_SIZE}
      defaultViewType={viewType}
    >
      <Workspace>
        <div className="harness-paged">
          <PagedDisplay />
        </div>
      </Workspace>
    </FilterGridProvider>
  );
}

function Harness() {
  const scenario = location.pathname.replace(/^\//, "");
  if (scenario === "edit") {
    return <EditGrid />;
  }
  if (scenario === "paged-list") {
    return <PagedGrid viewType="list" />;
  }
  if (scenario === "paged-table") {
    return <PagedGrid viewType="table" />;
  }
  if (scenario === "list" || scenario === "board") {
    return <ReadGrid viewType={scenario} />;
  }
  return <ReadGrid viewType="table" />;
}

const root = document.getElementById("root");
if (!root) {
  throw new Error("the harness page has no #root");
}
createRoot(root).render(<Harness />);
