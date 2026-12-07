import { describe, expect, test } from "bun:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  createBoardStore,
  formatValue,
  resolveTimeZone,
  createQueryStore,
  defaultQuery,
  getLaneQueries,
  encodeQuery,
  type Filter,
  type QueryState,
  type QueryStore,
  createGridSource,
  type GridFunctions,
} from "@kikstart/filter-grid";
import { createMemorySource } from "@kikstart/filter-grid/memory";

import { NO_PERSISTENCE } from "@kikstart/filter-grid";
import { TEST_GRID_DEF, TEST_ROWS } from "../ui/fields.fixture.ts";
import { createMemoryDataSource } from "../ui/grid.fixture.tsx";
import {
  useFilterGridActions,
  useFilterGridState,
  type FilterGridState,
  type FilterGridActions,
} from "./filter-grid-context.tsx";
import { useGridLayout, useQueryState } from "./filter-grid-hooks.ts";
import { useValueFormat } from "../ui/messages.tsx";
import {
  FilterGridProvider,
  StaticFilterGridProvider,
} from "./filter-grid-provider.tsx";
import {
  listUrlNames,
  readUrlState,
  toQueryString,
  toUrlValues,
  type UrlValues,
  encodeStore,
  encodeView,
} from "@kikstart/filter-grid";
import { createUrlSync, type UrlSync } from "@kikstart/filter-grid";

const DEF = TEST_GRID_DEF;
const BASE = defaultQuery(DEF);
const source = createMemoryDataSource(DEF, TEST_ROWS);
const CAPABILITIES = source.capabilities;

function statusAnyOf(values: string[]): Filter {
  return { field: "status", op: "in", values };
}

function regionAnyOf(values: string[]): Filter {
  return { field: "region", op: "in", values };
}

function Readout() {
  const query = useQueryState();
  const layout = useGridLayout();
  return <output>{JSON.stringify({ query, layout })}</output>;
}

interface Shown {
  query: QueryState;
  layout: string;
}

function readAll(element: ReactElement): Shown[] {
  const html = renderToStaticMarkup(element);
  return [...html.matchAll(/<output>(.*?)<\/output>/g)].map(
    (match) => JSON.parse(match[1].replaceAll("&quot;", '"')) as Shown,
  );
}

function read(element: ReactElement): Shown {
  return readAll(element)[0];
}

function renderAt(search: string) {
  return read(
    <FilterGridProvider
      def={DEF}
      rows={TEST_ROWS}
      queryString={search}
      columnPersistence={NO_PERSISTENCE}
    >
      <Readout />
    </FilterGridProvider>,
  );
}

describe("edit mode in the URL", () => {
  test("it is read and written as edit=1, only on the table layout, and never in a saved view", () => {
    expect(readUrlState(DEF, CAPABILITIES, "edit=1").edit).toBe(true);
    expect(readUrlState(DEF, CAPABILITIES, "layout=list&edit=1").edit).toBe(
      false,
    );
    const store = createQueryStore(DEF, CAPABILITIES, BASE, "table", true);
    expect(encodeStore(store)).toContain("edit=1");
    expect(encodeView(store)).not.toContain("edit");
  });
});

describe("the URL parsers", () => {
  test("the key map is built from the def at runtime, on core's keys", () => {
    const filterKeys = Object.entries(CAPABILITIES.filterOps).flatMap(
      ([field, ops]) => ops.map((op) => `f.${field}.${op}`),
    );
    expect(listUrlNames(CAPABILITIES)).toEqual([
      ...filterKeys,
      "match",
      "group",
      "q",
      "sort",
      "cursor",
      "layout",
      "edit",
    ]);
    expect(filterKeys).toContain("f.status.in");
    expect(filterKeys).toContain("f.total.between");
    expect(filterKeys).toContain("f.note.blank");
    expect(filterKeys).not.toContain("f.name.blank");
  });

  test("a state written to the URL is the one core encodes, and reads back", () => {
    const state = {
      query: {
        ...BASE,
        filters: [
          { field: "total", op: "gte" as const, value: "100" },
          statusAnyOf(["open", "done"]),
          regionAnyOf(["north"]),
        ],
        sort: [{ field: "total", direction: "asc" as const }],
      },
      layout: "list" as const,
      edit: false,
    };
    const values = toUrlValues(DEF, CAPABILITIES, state);
    expect(values).toEqual({
      ...Object.fromEntries(
        Object.entries(CAPABILITIES.filterOps).flatMap(([field, ops]) =>
          ops.map((op) => [`f.${field}.${op}`, []]),
        ),
      ),
      "f.status.in": ["open", "done"],
      "f.region.in": ["north"],
      "f.total.gte": ["100"],
      match: null,
      group: null,
      q: null,
      sort: "total.asc",
      cursor: null,
      layout: "list",
      edit: null,
    });
    const queryString = toQueryString(CAPABILITIES, values);
    const core = encodeQuery(DEF, state.query);
    for (const [name, value] of core) {
      expect(new URLSearchParams(queryString).getAll(name)).toContain(value);
    }
    expect([...new URLSearchParams(queryString)]).toHaveLength(
      [...core].length + 1,
    );
    expect(readUrlState(DEF, source.capabilities, queryString)).toEqual(state);
  });
});

describe("the provider on the server", () => {
  test("it starts from the queryString prop, with several values, a sort and a layout", () => {
    expect(
      renderAt(
        "?f.status.in=open&f.status.in=done&sort=total.asc&layout=board",
      ),
    ).toEqual({
      query: {
        ...BASE,
        filters: [statusAnyOf(["open", "done"])],
        sort: [{ field: "total", direction: "asc" }],
      },
      layout: "board",
    });
  });

  test("an empty URL is the default query in the table layout", () => {
    expect(renderAt("")).toEqual({ query: BASE, layout: "table" });
  });

  test("a URL nothing answers falls back to the default query", () => {
    expect(renderAt("?f.status.in=nope&sort=total.asc").query).toEqual(BASE);
    expect(renderAt("?sort=missing.asc").query).toEqual(BASE);
  });

  test("a parameter the def does not own is left alone", () => {
    expect(
      renderAt("?utm_source=mail&f.unknown.in=x&f.status=open&q=name").query,
    ).toEqual({
      ...BASE,
      search: "name",
    });
  });

  test("without a queryString it is the default query", () => {
    expect(
      read(
        <FilterGridProvider
          def={DEF}
          rows={TEST_ROWS}
          columnPersistence={NO_PERSISTENCE}
        >
          <Readout />
        </FilterGridProvider>,
      ),
    ).toEqual({ query: BASE, layout: "table" });
  });
});

describe("the default layout", () => {
  function captureDefault(queryString?: string): FilterGridState {
    const states: FilterGridState[] = [];
    function Capture() {
      states.push(useFilterGridState());
      return null;
    }
    renderToStaticMarkup(
      <FilterGridProvider
        def={DEF}
        rows={TEST_ROWS}
        defaultLayout="list"
        queryString={queryString}
        columnPersistence={NO_PERSISTENCE}
      >
        <Capture />
      </FilterGridProvider>,
    );
    return states[0];
  }

  test("with no layout in the URL the grid opens on the default, and the URL still wins", () => {
    expect(
      read(
        <FilterGridProvider
          def={DEF}
          rows={TEST_ROWS}
          defaultLayout="list"
          columnPersistence={NO_PERSISTENCE}
        >
          <Readout />
        </FilterGridProvider>,
      ),
    ).toEqual({ query: BASE, layout: "list" });
    expect(captureDefault("layout=table").query.getLayout()).toBe("table");
  });

  test("switching away from the default writes the layout, and back to it removes it", () => {
    const { query } = captureDefault();
    const url: UrlValues = {};
    createUrlSync(query, (state) =>
      Object.assign(
        url,
        toUrlValues(DEF, CAPABILITIES, state, "", query.defaultLayout),
      ),
    ).start();
    expect(toQueryString(CAPABILITIES, url)).toBe("");
    query.setLayout("table");
    expect(toQueryString(CAPABILITIES, url)).toBe("layout=table");
    expect(encodeStore(query)).toBe("layout=table");
    query.setLayout("list");
    expect(toQueryString(CAPABILITIES, url)).toBe("");
  });

  test("a saved view keeps its layout whatever the default", () => {
    const { query } = captureDefault();
    expect(encodeView(query)).toBe("layout=list");
  });
});

interface PrefixedGrid {
  store: QueryStore;
  sync: UrlSync;
}

function connectGrid(url: UrlValues, prefix: string): PrefixedGrid {
  const store = createQueryStore(DEF, source.capabilities, BASE);
  const sync = createUrlSync(store, (state) =>
    Object.assign(url, toUrlValues(DEF, CAPABILITIES, state, prefix)),
  );
  sync.start();
  return { store, sync };
}

const TWO_GRIDS =
  "?a.f.status.in=open&a.q=acme&b.f.status.in=done&b.layout=list&q=stray";

describe("two grids on one page", () => {
  test("a prefix puts every key of a grid under its own name", () => {
    expect(listUrlNames(CAPABILITIES, "a")).toEqual(
      listUrlNames(CAPABILITIES).map((key) => `a.${key}`),
    );
  });

  test("each provider reads its own keys from one URL", () => {
    const [first, second] = readAll(
      <>
        <FilterGridProvider
          def={DEF}
          rows={TEST_ROWS}
          urlPrefix="a"
          queryString={TWO_GRIDS}
          columnPersistence={NO_PERSISTENCE}
        >
          <Readout />
        </FilterGridProvider>
        <FilterGridProvider
          def={DEF}
          rows={TEST_ROWS}
          urlPrefix="b"
          queryString={TWO_GRIDS}
          columnPersistence={NO_PERSISTENCE}
        >
          <Readout />
        </FilterGridProvider>
      </>,
    );
    expect(first).toEqual({
      query: { ...BASE, filters: [statusAnyOf(["open"])], search: "acme" },
      layout: "table",
    });
    expect(second).toEqual({
      query: { ...BASE, filters: [statusAnyOf(["done"])] },
      layout: "list",
    });
  });

  test("a change in one grid is written under its prefix and never reaches the other", () => {
    const url: UrlValues = {};
    const first = connectGrid(url, "a");
    const second = connectGrid(url, "b");
    first.store.dispatch({ type: "setSearch", value: "acme" });
    first.store.setLayout("board");
    second.sync.navigate(toQueryString(CAPABILITIES, url, "b"));
    expect(second.store.getQuery()).toEqual(BASE);
    expect(second.store.getLayout()).toBe("table");
    second.store.dispatch({ type: "setFilter", filter: statusAnyOf(["done"]) });
    first.sync.navigate(toQueryString(CAPABILITIES, url, "a"));
    expect(first.store.getQuery()).toEqual({ ...BASE, search: "acme" });
    expect(toQueryString(CAPABILITIES, url, "a")).toBe("q=acme&layout=board");
    expect(toQueryString(CAPABILITIES, url, "b")).toBe("f.status.in=done");
    expect(url["a.q"]).toBe("acme");
    expect(url["b.f.status.in"]).toEqual(["done"]);
    expect(url.q).toBeUndefined();
  });
});

describe("the actions", () => {
  test("moveRow moves through the board, then reloads the count and the total while they are read, and the facets ask nothing with no panel mounted", async () => {
    const calls: string[] = [];
    const memory = createMemorySource(DEF, TEST_ROWS);
    const counting: GridFunctions = {
      ...memory,
      facets: (query, signal) => {
        calls.push("facets");
        return memory.facets(query, signal);
      },
      count: (query, signal) => {
        calls.push("count");
        return memory.count(query, signal);
      },
      totals: (query, signal) => {
        calls.push("total");
        return memory.totals(query, signal);
      },
      changeLane: async ([{ id, lane }]) => {
        calls.push(`move ${id} ${lane}`);
        return [{ ...TEST_ROWS[0], id, status: lane ?? null }];
      },
    };
    const captured: FilterGridActions[] = [];
    const states: FilterGridState[] = [];
    function Capture() {
      captured.push(useFilterGridActions());
      states.push(useFilterGridState());
      return null;
    }
    renderToStaticMarkup(
      <StaticFilterGridProvider
        def={DEF}
        server={counting}
        queryString=""
        columnPersistence={NO_PERSISTENCE}
      >
        <Capture />
      </StaticFilterGridProvider>,
    );
    const grid = createGridSource(DEF, counting);
    const lanes = getLaneQueries(DEF, BASE, grid);
    const board = createBoardStore(DEF, grid, lanes ?? new Map());
    board.subscribe(() => undefined);
    states[0].count.subscribe(() => undefined);
    states[0].total.subscribe(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 10));
    calls.length = 0;
    const id = String(TEST_ROWS[0].id);
    const moved = await captured[0].moveRow(board, {
      id,
      from: "open",
      to: "done",
      index: 0,
    });
    expect(moved.status).toBe("done");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(calls).toEqual([`move ${id} done`, "count", "total"]);
  });
});

describe("the grid's time zone", () => {
  function Zoned() {
    const view = useValueFormat();
    const field = DEF.fields.find((item) => item.key === "created_at");
    return (
      <span>
        {view.timeZone}|
        {field ? formatValue(field, "2026-01-01T20:00:00Z", view) : ""}
      </span>
    );
  }

  test("is the application's, else the viewer's, and every cell reads it", () => {
    const render = (timeZone?: string) =>
      renderToStaticMarkup(
        <StaticFilterGridProvider
          def={DEF}
          rows={TEST_ROWS}
          queryString=""
          timeZone={timeZone}
          columnPersistence={NO_PERSISTENCE}
        >
          <Zoned />
        </StaticFilterGridProvider>,
      );
    expect(render("Asia/Tokyo")).toBe(
      "<span>Asia/Tokyo|Jan 2, 2026, 5:00 AM</span>",
    );
    expect(render("Not/AZone")).toContain(`<span>${resolveTimeZone()}|`);
    expect(render()).toContain(`<span>${resolveTimeZone()}|`);
  });
});

describe("the static provider", () => {
  test("under a prefix it reads its own keys of the search prop", () => {
    expect(
      read(
        <StaticFilterGridProvider
          def={DEF}
          rows={TEST_ROWS}
          urlPrefix="b"
          queryString="f.region.in=north&b.f.region.in=south&b.layout=list"
          columnPersistence={NO_PERSISTENCE}
        >
          <Readout />
        </StaticFilterGridProvider>,
      ),
    ).toEqual({
      query: { ...BASE, filters: [regionAnyOf(["south"])] },
      layout: "list",
    });
  });

  test("it needs no adapter and starts from the search prop", () => {
    expect(
      read(
        <StaticFilterGridProvider
          def={DEF}
          rows={TEST_ROWS}
          queryString="f.region.in=south&layout=list"
          columnPersistence={NO_PERSISTENCE}
        >
          <Readout />
        </StaticFilterGridProvider>,
      ),
    ).toEqual({
      query: { ...BASE, filters: [regionAnyOf(["south"])] },
      layout: "list",
    });
  });
});
