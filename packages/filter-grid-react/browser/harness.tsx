import { useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Button } from "@ui-sdk/react/button";
import { MenuItem } from "@ui-sdk/react/menu";

import {
  defaultQuery,
  isGridViewType,
  type GridRow,
  type GridViewType,
} from "@kikstart/filter-grid";
import {
  createMemorySource,
  type MemoryFunctions,
} from "@kikstart/filter-grid/memory";

import { EditableDataGrid, EditButton } from "../src/edit/index.ts";
import { FilterGridProvider, useRowSelection } from "../src/index.ts";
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
  GridView,
  RowList,
  ViewTypeSwitch,
  SearchFilter,
  SortMenu,
  StatusBoard,
  type GridCells,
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

interface CountedTitleProps {
  row: GridRow;
}

interface ChangeElsewhereProps {
  source: MemoryFunctions;
}

function Workspace({ children }: WorkspaceProps) {
  return (
    <main className="harness">
      <header className="harness-head">
        <CountDisplay />
        <ViewTypeSwitch />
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

function ReadTable() {
  return <DataGrid rowNumbers />;
}

function ReadCards() {
  return <CardList titleField="title" badgeField="status" />;
}

function RowIcon() {
  return <i data-row-icon>★</i>;
}

function ReadList() {
  return (
    <RowList
      titleField="title"
      endFields={["owner", "due_on"]}
      icon={RowIcon}
      onRowOpen={(row) => {
        window.openedTitle = String(row.title);
      }}
      rowActions={() => <MenuItem value="rename">Rename</MenuItem>}
    />
  );
}

function ReadBoard() {
  return <StatusBoard titleField="title" detailFields={["team", "points"]} />;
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
        <GridView
          table={ReadTable}
          list={ReadList}
          cards={ReadCards}
          board={ReadBoard}
        />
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

declare global {
  interface Window {
    titleDraws?: number;
    openedTitle?: string;
  }
}

// Counts how often a title is drawn, so a test can see which rows one tick draws again.
function CountedTitle({ row }: CountedTitleProps) {
  useEffect(() => {
    window.titleDraws = (window.titleDraws ?? 0) + 1;
  });
  return <bdi>{String(row.title)}</bdi>;
}

const COUNTED_CELLS: GridCells = {
  title: (_value, row) => <CountedTitle row={row} />,
};

function PagedCards() {
  return (
    <CardList
      titleField="title"
      badgeField="status"
      cells={COUNTED_CELLS}
      selectionActions={<BulkAction />}
    />
  );
}

function PagedList() {
  return (
    <RowList
      titleField="title"
      cells={COUNTED_CELLS}
      selectionActions={<BulkAction />}
    />
  );
}

function PagedTable() {
  return (
    <DataGrid.Root cells={COUNTED_CELLS}>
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
          <GridView table={PagedTable} list={PagedList} cards={PagedCards} />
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
  const [paged, viewType] = scenario.startsWith("paged-")
    ? [true, scenario.slice("paged-".length)]
    : [false, scenario];
  const shown = isGridViewType(viewType) ? viewType : "table";
  return paged ? <PagedGrid viewType={shown} /> : <ReadGrid viewType={shown} />;
}

const root = document.getElementById("root");
if (!root) {
  throw new Error("the harness page has no #root");
}
createRoot(root).render(<Harness />);
