import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { renderToString } from "react-dom/server";

import { NO_STORAGE, type BaseGridDef } from "@kikstart/filter-grid";

import { FilterGridProvider } from "../provider/filter-grid-provider.tsx";
import { DataGrid } from "./data-grid.tsx";
import { TEST_GRID_DEF, TEST_ROWS } from "./fields.fixture.ts";
import { createStillUrl } from "./grid.fixture.tsx";
import { warnMissingNonce } from "./layout-script.tsx";

const HIDDEN_NOTE: BaseGridDef = {
  ...TEST_GRID_DEF,
  fields: TEST_GRID_DEF.fields.map((field) =>
    field.key === "note" ? { ...field, hidden: true } : field,
  ),
};

function readPlan(html: string) {
  const data = /data-filter-grid="([^"]*)"/.exec(html)?.[1] ?? "";
  return JSON.parse(data.replaceAll("&quot;", '"').replaceAll("&amp;", "&"));
}

describe("the server's grid HTML", () => {
  test("runs the layout script before the grid, with the provider's nonce", () => {
    const html = renderToString(
      <FilterGridProvider
        def={HIDDEN_NOTE}
        rows={TEST_ROWS}
        url={createStillUrl()}
        nonce="abc"
      >
        <DataGrid />
      </FilterGridProvider>,
    );
    const script = html.indexOf('<script nonce="abc" data-filter-grid=');
    expect(script).toBeGreaterThan(-1);
    expect(script).toBeLessThan(html.indexOf('data-part="grid-header"'));
  });

  test("with the default storage the script reads every layout part, for the def's fields", () => {
    const plan = readPlan(
      renderToString(
        <FilterGridProvider
          def={HIDDEN_NOTE}
          rows={TEST_ROWS}
          url={createStillUrl()}
        >
          <DataGrid />
        </FilterGridProvider>,
      ),
    );
    expect(plan.id).toBe(HIDDEN_NOTE.id);
    expect(plan.parts).toEqual(["columns", "sidebar", "row-panel"]);
    expect(plan.fields).toContainEqual({
      key: "note",
      label: "Note",
      hidden: true,
    });
  });

  test("with the application's own storage the script reads no layout part, only the address", () => {
    const plan = readPlan(
      renderToString(
        <FilterGridProvider
          def={TEST_GRID_DEF}
          rows={TEST_ROWS}
          storage={NO_STORAGE}
        >
          <DataGrid />
        </FilterGridProvider>,
      ),
    );
    expect(plan.parts).toEqual([]);
    expect(plan.url).toMatchObject({ viewTypeName: "view-type" });
  });
});

describe("the view named in the address", () => {
  test("the script reads the grid's own key, with its prefix and default", () => {
    const plan = readPlan(
      renderToString(
        <FilterGridProvider
          def={TEST_GRID_DEF}
          rows={TEST_ROWS}
          urlPrefix="a"
          defaultViewType="list"
        >
          <DataGrid />
        </FilterGridProvider>,
      ),
    );
    expect(plan.url).toMatchObject({
      viewTypeName: "a.view-type",
      defaultViewType: "list",
      viewTypes: ["table", "list", "cards", "board"],
    });
  });

  test("the view the server rendered is the one the address is compared with", () => {
    const html = renderToString(
      <FilterGridProvider
        def={TEST_GRID_DEF}
        rows={TEST_ROWS}
        initialState={{ query: { viewType: "list" } }}
      >
        <DataGrid />
      </FilterGridProvider>,
    );
    expect(readPlan(html).url).toMatchObject({
      defaultViewType: "table",
      renderedViewType: "list",
      emptyViewType: "list",
    });
  });

  test("a grid given its own url adapter reads no address", () => {
    const plan = readPlan(
      renderToString(
        <FilterGridProvider
          def={TEST_GRID_DEF}
          rows={TEST_ROWS}
          url={createStillUrl()}
        >
          <DataGrid />
        </FilterGridProvider>,
      ),
    );
    expect(plan.url).toBeNull();
  });
});

describe("Sort before the first paint", () => {
  function readUnsorted(def: BaseGridDef): string[] {
    return readPlan(
      renderToString(
        <FilterGridProvider def={def} rows={TEST_ROWS}>
          <DataGrid />
        </FilterGridProvider>,
      ),
    ).url.unsortedViewTypes;
  }

  test("only a board in a fixed order tells the script to hide Sort", () => {
    expect(readUnsorted(TEST_GRID_DEF)).toEqual([]);
    expect(readUnsorted({ ...TEST_GRID_DEF, reorderField: "rank" })).toEqual([
      "board",
    ]);
  });
});

describe("the missing nonce warning", () => {
  const global = globalThis as { document?: unknown };

  afterEach(() => {
    delete global.document;
  });

  function page(...nonces: string[]) {
    global.document = { scripts: nonces.map((nonce) => ({ nonce })) };
  }

  test("fires once, only when the page's scripts carry a nonce and the grid has none", () => {
    const warn = spyOn(console, "warn").mockImplementation(() => undefined);
    page("n0nce");
    warnMissingNonce("n0nce");
    page("", "");
    warnMissingNonce(undefined);
    expect(warn).toHaveBeenCalledTimes(0);
    page("", "n0nce");
    warnMissingNonce(undefined);
    expect(warn).toHaveBeenCalledTimes(1);
    warnMissingNonce(undefined);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
