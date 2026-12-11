import { createStillUrl } from "../ui/grid.fixture.tsx";
import { readGridQuery, NO_STORAGE } from "@kikstart/filter-grid";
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

import { TEST_GRID_DEF, TEST_ROWS } from "../ui/fields.fixture.ts";
import { createMemoryDataSource } from "../ui/grid.fixture.tsx";
import {
  useFilterGridActions,
  useFilterGridState,
  type FilterGridState,
  type FilterGridActions,
} from "./filter-grid-context.tsx";
import { useGridViewType, useQueryState } from "./filter-grid-hooks.ts";
import { useValueFormat } from "../ui/messages.tsx";
import { FilterGridProvider } from "./filter-grid-provider.tsx";
import {
  listUrlNames,
  readUrlState,
  toPrefixedValues,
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
  const viewType = useGridViewType();
  return <output>{JSON.stringify({ query, viewType })}</output>;
}

interface Shown {
  query: QueryState;
  viewType: string;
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
      storage={NO_STORAGE}
      def={DEF}
      rows={TEST_ROWS}
      initialState={{ query: readGridQuery(DEF, search) }}
    >
      <Readout />
    </FilterGridProvider>,
  );
}

describe("edit mode in the URL", () => {
  test("it is read and written as edit=1, only on the table view type, and never in a saved view", () => {
    expect(readUrlState(DEF, CAPABILITIES, "edit=1").edit).toBe(true);
    expect(readUrlState(DEF, CAPABILITIES, "view-type=list&edit=1").edit).toBe(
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
      "view-type",
      "edit",
      "row",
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
      viewType: "list" as const,
      edit: false,
      row: "7",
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
      "view-type": "list",
      edit: null,
      row: "7",
    });
    const queryString = toQueryString(CAPABILITIES, values);
    const core = encodeQuery(DEF, state.query);
    for (const [name, value] of core) {
      expect(new URLSearchParams(queryString).getAll(name)).toContain(value);
    }
    expect([...new URLSearchParams(queryString)]).toHaveLength(
      [...core].length + 2,
    );
    expect(readUrlState(DEF, source.capabilities, queryString)).toEqual(state);
  });
});

describe("the provider on the server", () => {
  test("it starts from the queryString prop, with several values, a sort and a view type", () => {
    expect(
      renderAt(
        "?f.status.in=open&f.status.in=done&sort=total.asc&view-type=board",
      ),
    ).toEqual({
      query: {
        ...BASE,
        filters: [statusAnyOf(["open", "done"])],
        sort: [{ field: "total", direction: "asc" }],
      },
      viewType: "board",
    });
  });

  test("an empty URL is the default query in the table view type", () => {
    expect(renderAt("")).toEqual({ query: BASE, viewType: "table" });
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

  test("without an initial state it is the default query", () => {
    expect(
      read(
        <FilterGridProvider storage={NO_STORAGE} def={DEF} rows={TEST_ROWS}>
          <Readout />
        </FilterGridProvider>,
      ),
    ).toEqual({ query: BASE, viewType: "table" });
  });
});

describe("the default view type", () => {
  function captureDefault(queryString?: string): FilterGridState {
    const states: FilterGridState[] = [];
    function Capture() {
      states.push(useFilterGridState());
      return null;
    }
    renderToStaticMarkup(
      <FilterGridProvider
        storage={NO_STORAGE}
        def={DEF}
        rows={TEST_ROWS}
        defaultViewType="list"
        initialState={{ query: readGridQuery(DEF, queryString ?? "") }}
      >
        <Capture />
      </FilterGridProvider>,
    );
    return states[0];
  }

  test("with no view type in the URL the grid opens on the default, and the URL still wins", () => {
    expect(captureDefault().query.getViewType()).toBe("list");
    expect(captureDefault("view-type=table").query.getViewType()).toBe("table");
  });

  test("a saved view keeps its view type whatever the default", () => {
    const { query } = captureDefault();
    expect(encodeView(query)).toBe("view-type=list");
  });
});

interface PrefixedGrid {
  store: QueryStore;
  sync: UrlSync;
}

function connectGrid(url: UrlValues, prefix: string): PrefixedGrid {
  const store = createQueryStore(DEF, source.capabilities, BASE);
  const sync = createUrlSync(store, {
    ...createStillUrl(),
    write: (queryString) =>
      Object.assign(url, toPrefixedValues(CAPABILITIES, queryString, prefix)),
  });
  sync.start();
  return { store, sync };
}

const TWO_GRIDS =
  "?a.f.status.in=open&a.q=acme&b.f.status.in=done&b.view-type=list&q=stray";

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
          storage={NO_STORAGE}
          def={DEF}
          rows={TEST_ROWS}
          urlPrefix="a"
          initialState={{ query: readGridQuery(DEF, TWO_GRIDS, "a") }}
        >
          <Readout />
        </FilterGridProvider>
        <FilterGridProvider
          storage={NO_STORAGE}
          def={DEF}
          rows={TEST_ROWS}
          urlPrefix="b"
          initialState={{ query: readGridQuery(DEF, TWO_GRIDS, "b") }}
        >
          <Readout />
        </FilterGridProvider>
      </>,
    );
    expect(first).toEqual({
      query: { ...BASE, filters: [statusAnyOf(["open"])], search: "acme" },
      viewType: "table",
    });
    expect(second).toEqual({
      query: { ...BASE, filters: [statusAnyOf(["done"])] },
      viewType: "list",
    });
  });

  test("a change in one grid is written under its prefix and never reaches the other", () => {
    const url: UrlValues = {};
    const first = connectGrid(url, "a");
    const second = connectGrid(url, "b");
    first.store.dispatch({ type: "setSearch", value: "acme" });
    first.store.setViewType("board");
    second.sync.navigate(toQueryString(CAPABILITIES, url, "b"));
    expect(second.store.getQuery()).toEqual(BASE);
    expect(second.store.getViewType()).toBe("table");
    second.store.dispatch({ type: "setFilter", filter: statusAnyOf(["done"]) });
    first.sync.navigate(toQueryString(CAPABILITIES, url, "a"));
    expect(first.store.getQuery()).toEqual({ ...BASE, search: "acme" });
    expect(toQueryString(CAPABILITIES, url, "a")).toBe(
      "q=acme&view-type=board",
    );
    expect(toQueryString(CAPABILITIES, url, "b")).toBe("f.status.in=done");
    expect(url["a.q"]).toBe("acme");
    expect(url["b.f.status.in"]).toEqual(["done"]);
    expect(url.q).toBeUndefined();
  });
});

describe("the actions", () => {
  test("moveRow moves through the board, then reloads the count and the total in one request while they are read", async () => {
    const calls: string[] = [];
    const memory = createMemorySource(DEF, TEST_ROWS);
    const counting: GridFunctions = {
      ...memory,
      getRows: (request, signal) => {
        if (request.limit === 0) {
          const { includeCount: count, includeTotals: totals } = request;
          calls.push(
            `summary count:${count === true} totals:${totals === true}`,
          );
        }
        return memory.getRows(request, signal);
      },
      moveRow: async ({ writes: [{ id, lane }] }) => {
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
      <FilterGridProvider
        url={createStillUrl()}
        storage={NO_STORAGE}
        def={DEF}
        server={counting}
        initialState={{ query: readGridQuery(DEF, "") }}
      >
        <Capture />
      </FilterGridProvider>,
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
    expect(calls).toEqual([
      `move ${id} done`,
      "summary count:true totals:true",
    ]);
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
        <FilterGridProvider
          url={createStillUrl()}
          storage={NO_STORAGE}
          def={DEF}
          rows={TEST_ROWS}
          initialState={{ query: readGridQuery(DEF, "") }}
          timeZone={timeZone}
        >
          <Zoned />
        </FilterGridProvider>,
      );
    expect(render("Asia/Tokyo")).toContain(
      "<span>Asia/Tokyo|Jan 2, 2026, 5:00 AM</span>",
    );
    expect(render("Not/AZone")).toContain(`<span>${resolveTimeZone()}|`);
    expect(render()).toContain(`<span>${resolveTimeZone()}|`);
  });
});

describe("the initial state", () => {
  test("under a prefix a query read from an address holds only its own keys", () => {
    expect(
      read(
        <FilterGridProvider
          url={createStillUrl()}
          storage={NO_STORAGE}
          def={DEF}
          rows={TEST_ROWS}
          urlPrefix="b"
          initialState={{
            query: readGridQuery(
              DEF,
              "f.region.in=north&b.f.region.in=south&b.view-type=list",
              "b",
            ),
          }}
        >
          <Readout />
        </FilterGridProvider>,
      ),
    ).toEqual({
      query: { ...BASE, filters: [regionAnyOf(["south"])] },
      viewType: "list",
    });
  });

  test("the grid starts from it on the server", () => {
    expect(
      read(
        <FilterGridProvider
          url={createStillUrl()}
          storage={NO_STORAGE}
          def={DEF}
          rows={TEST_ROWS}
          initialState={{
            query: readGridQuery(DEF, "f.region.in=south&view-type=list"),
          }}
        >
          <Readout />
        </FilterGridProvider>,
      ),
    ).toEqual({
      query: { ...BASE, filters: [regionAnyOf(["south"])] },
      viewType: "list",
    });
  });
});
