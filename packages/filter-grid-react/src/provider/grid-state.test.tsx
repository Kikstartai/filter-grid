import { afterEach, describe, expect, test } from "bun:test";
import { renderToString } from "react-dom/server";

import {
  defaultColumns,
  FILTER_GRID_SCRIPT,
  NO_STORAGE,
  patchColumn,
  type GridStateHandle,
} from "@kikstart/filter-grid";

import { FilterGridScript } from "../filter-grid-script.tsx";
import { TEST_GRID_DEF, TEST_ROWS } from "../ui/fields.fixture.ts";
import { createStillUrl } from "../ui/grid.fixture.tsx";
import { DataGrid } from "../ui/data-grid.tsx";
import { FilterSidebar } from "../ui/filter-sidebar.tsx";
import { useGridState } from "./filter-grid-hooks.ts";
import { FilterGridProvider } from "./filter-grid-provider.tsx";

const DEF = TEST_GRID_DEF;

afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
});

describe("useGridState", () => {
  test("sets the query and the layout and reads them back", () => {
    const handles: GridStateHandle[] = [];
    function Capture() {
      handles.push(useGridState());
      return null;
    }
    renderToString(
      <FilterGridProvider
        def={DEF}
        rows={TEST_ROWS}
        url={createStillUrl()}
        storage={NO_STORAGE}
      >
        <Capture />
      </FilterGridProvider>,
    );
    const [grid] = handles;
    let changes = 0;
    grid.subscribe(() => {
      changes += 1;
    });
    const columns = patchColumn(grid.getState().layout.columns, "note", {
      visible: false,
    });
    grid.setState({
      query: { search: "acme", display: "list" },
      layout: { columns, sidebar: false },
    });
    expect(grid.getState().query).toMatchObject({
      search: "acme",
      display: "list",
    });
    expect(grid.getState().layout).toMatchObject({ columns, sidebar: false });
    expect(changes).toBeGreaterThan(0);
  });
});

describe("the initial state", () => {
  const columns = patchColumn(defaultColumns(DEF.fields), "name", {
    width: 280,
  });
  const initialState = {
    query: {
      filters: [{ field: "status", op: "in" as const, values: ["open"] }],
    },
    layout: { columns, sidebar: false },
  };

  function render() {
    return renderToString(
      <FilterGridProvider
        def={{ ...DEF, filters: ["status"] }}
        rows={TEST_ROWS}
        url={createStillUrl()}
        initialState={initialState}
      >
        <FilterSidebar>
          <span />
        </FilterSidebar>
        <DataGrid />
      </FilterGridProvider>,
    );
  }

  test("the server renders it: the query's rows and the layout's widths and closed sidebar", () => {
    const html = render();
    expect(html).toContain("280px");
    expect(html).toContain(
      "--fg-sidebar-display:var(--fg-things--sidebar, none)",
    );
    expect(html).not.toContain(">done<");
  });

  test("the hydration render is the server's, whatever the browser stored", () => {
    const server = render();
    const items = new Map([
      ["filter-grid:things:sidebar", "true"],
      [
        "filter-grid:things:columns",
        JSON.stringify([{ key: "name", width: 500 }]),
      ],
    ]);
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => items.set(key, value),
      },
    };
    expect(render()).toBe(server);
  });
});

describe("a grid with its own storage", () => {
  test("removes the local styles key, so FilterGridScript never paints the local layout again", () => {
    const items = new Map([
      [
        "filter-grid:things:styles",
        JSON.stringify({ "--fg-things--sidebar": "none" }),
      ],
      ["filter-grid:other:styles", "{}"],
    ]);
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => items.set(key, value),
        removeItem: (key: string) => items.delete(key),
      },
    };
    renderToString(
      <FilterGridProvider
        def={DEF}
        rows={TEST_ROWS}
        url={createStillUrl()}
        storage={{
          load: () => ({ layout: {}, views: [] }),
          save: () => undefined,
        }}
      >
        {null}
      </FilterGridProvider>,
    );
    expect([...items.keys()]).toEqual(["filter-grid:other:styles"]);
  });
});

describe("FilterGridScript", () => {
  test("renders the one fixed script with the application's nonce", () => {
    const html = renderToString(<FilterGridScript nonce="abc" />);
    expect(html).toContain('nonce="abc"');
    expect(html).toContain(
      FILTER_GRID_SCRIPT.replaceAll('"', "&quot;").slice(0, 40),
    );
    expect(html.match(/<script/g)).toHaveLength(1);
  });
});
