import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { renderToString } from "react-dom/server";

import type { BaseGridDef } from "@kikstart/filter-grid";

import {
  FilterGridProvider,
  StaticFilterGridProvider,
} from "../provider/filter-grid-provider.tsx";
import { DataGrid } from "./data-grid.tsx";
import { TEST_GRID_DEF, TEST_ROWS } from "./fields.fixture.ts";
import { warnMissingNonce } from "./layout-script.tsx";

const HIDDEN_NOTE: BaseGridDef = {
  ...TEST_GRID_DEF,
  fields: TEST_GRID_DEF.fields.map((field) =>
    field.key === "note" ? { ...field, hidden: true } : field,
  ),
};

function renderGrid(nonce?: string): string {
  return renderToString(
    <StaticFilterGridProvider
      def={HIDDEN_NOTE}
      rows={TEST_ROWS}
      queryString=""
      nonce={nonce}
    >
      <DataGrid />
    </StaticFilterGridProvider>,
  );
}

describe("the server's grid HTML", () => {
  test("carries every field, each placed by its variable with the default as fallback", () => {
    const html = renderGrid();
    expect(html).toMatch(
      /data-header="note"[^>]*style="[^"]*display:var\(--qg-things-note-d, none\)/,
    );
    expect(html).toMatch(
      /data-header="name"[^>]*style="[^"]*width:var\(--qg-things-name-w, \d+px\)/,
    );
    expect(html).toMatch(/order:var\(--qg-things-name-o, \d+\)/);
  });

  test("runs the layout script before the grid, with the provider's nonce", () => {
    const html = renderGrid("abc");
    const script = html.indexOf('<script nonce="abc" data-filter-grid=');
    expect(script).toBeGreaterThan(-1);
    expect(script).toBeLessThan(html.indexOf('data-part="grid-header"'));
  });
});

function readPlan(html: string) {
  const data = /data-filter-grid="([^"]*)"/.exec(html)?.[1] ?? "";
  return JSON.parse(data.replaceAll("&quot;", '"').replaceAll("&amp;", "&"));
}

const NO_STORE = {
  load: () => Promise.resolve(null),
  save: () => Promise.resolve(),
};

describe("the layout named in the address", () => {
  test("the script reads the grid's own layout key, with its prefix and default, even with no saved layout part", () => {
    const html = renderToString(
      <FilterGridProvider
        def={TEST_GRID_DEF}
        rows={TEST_ROWS}
        urlPrefix="a"
        defaultLayout="list"
        columnPersistence={NO_STORE}
        sidebarPersistence={NO_STORE}
        rowPanelPersistence={NO_STORE}
      >
        <DataGrid />
      </FilterGridProvider>,
    );
    const plan = readPlan(html);
    expect(plan.parts).toEqual([]);
    expect(plan.url).toMatchObject({
      layoutName: "a.layout",
      defaultLayout: "list",
      layouts: ["table", "list", "board"],
    });
  });

  test("the layout the server rendered is the one the address is compared with", () => {
    const html = renderToString(
      <FilterGridProvider
        def={TEST_GRID_DEF}
        rows={TEST_ROWS}
        queryString="layout=list"
      >
        <DataGrid />
      </FilterGridProvider>,
    );
    expect(readPlan(html).url).toMatchObject({
      defaultLayout: "table",
      renderedLayout: "list",
    });
  });

  test("a static grid's address is the application's, so its script reads none", () => {
    expect(readPlan(renderGrid()).url).toBeNull();
  });

  test("the table's frame gives way to a placeholder while the script has seen another layout", () => {
    const html = renderGrid();
    expect(html).toMatch(
      /data-pending-layout[^>]*style="display:var\(--qg-things--pending, none\)"/,
    );
    expect(html).toMatch(
      /data-part="grid"[^>]*style="[^"]*display:var\(--qg-things--frame, flex\)/,
    );
    expect(html.indexOf("data-pending-layout")).toBeLessThan(
      html.indexOf('data-part="grid"'),
    );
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
