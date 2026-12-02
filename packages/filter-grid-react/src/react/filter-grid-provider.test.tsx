import { describe, expect, test } from "bun:test";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  createBoardStore,
  createQueryStore,
  defaultQuery,
  getLaneQueries,
  encodeQuery,
  type DataSource,
  type Filter,
  type QueryState,
  type QueryStore,
} from "@kikstart/filter-grid";
import { createMemorySource } from "@kikstart/filter-grid/memory";
import { toFunctions } from "./functions.fixture.ts";

import { NO_PERSISTENCE } from "../components/column-state.ts";
import { TEST_GRID_DEF, TEST_ROWS } from "../components/fields.fixture.ts";
import {
  useFilterGridActions,
  type FilterGridActions,
} from "./filter-grid-context.tsx";
import { useGridLayout, useQueryState } from "./filter-grid-hooks.ts";
import {
  FilterGridProvider,
  StaticFilterGridProvider,
} from "./filter-grid-provider.tsx";
import {
  buildUrlParsers,
  readUrlState,
  toQueryString,
  toUrlValues,
  type UrlValues,
  encodeStore,
  encodeView,
} from "./url-state.ts";
import { createUrlSync, type UrlSync } from "./url-sync.ts";

const DEF = TEST_GRID_DEF;
const BASE = defaultQuery(DEF);
const source = createMemorySource(DEF, TEST_ROWS);
const CAPABILITIES = source.capabilities;

function statusAnyOf(values: string[]): Filter {
  return { field: "status", op: "any_of", values };
}

function regionAnyOf(values: string[]): Filter {
  return { field: "region", op: "any_of", values };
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
    <NuqsTestingAdapter searchParams={search}>
      <FilterGridProvider
        def={DEF}
        rows={TEST_ROWS}
        columnPersistence={NO_PERSISTENCE}
      >
        <Readout />
      </FilterGridProvider>
    </NuqsTestingAdapter>,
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
    expect(Object.keys(buildUrlParsers(CAPABILITIES))).toEqual([
      ...filterKeys,
      "match",
      "group",
      "q",
      "sort",
      "cursor",
      "layout",
      "edit",
    ]);
    expect(filterKeys).toContain("f.status.any_of");
    expect(filterKeys).toContain("f.total.between");
    expect(filterKeys).toContain("f.note.blank");
    expect(filterKeys).not.toContain("f.name.blank");
  });

  test("a state written for nuqs is the one core encodes, and reads back", () => {
    const state = {
      query: {
        ...BASE,
        filters: [
          { field: "total", op: "greater_or_equal" as const, value: "100" },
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
      "f.status.any_of": ["open", "done"],
      "f.region.any_of": ["north"],
      "f.total.greater_or_equal": ["100"],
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

describe("the provider under a nuqs adapter", () => {
  test("it starts from the URL, with several values, a sort and a layout", () => {
    expect(
      renderAt(
        "?f.status.any_of=open&f.status.any_of=done&sort=total.asc&layout=board",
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
    expect(renderAt("?f.status.any_of=nope&sort=total.asc").query).toEqual(
      BASE,
    );
    expect(renderAt("?sort=missing.asc").query).toEqual(BASE);
  });

  test("a parameter the def does not own is left alone", () => {
    expect(
      renderAt("?utm_source=mail&f.unknown.any_of=x&f.status=open&q=name")
        .query,
    ).toEqual({
      ...BASE,
      search: "name",
    });
  });

  test("without an adapter it says so", () => {
    expect(() =>
      renderToStaticMarkup(
        <FilterGridProvider
          def={DEF}
          rows={TEST_ROWS}
          columnPersistence={NO_PERSISTENCE}
        >
          <Readout />
        </FilterGridProvider>,
      ),
    ).toThrow(/adapter/i);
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

describe("two grids on one page", () => {
  test("a prefix puts every key of a grid under its own name", () => {
    expect(Object.keys(buildUrlParsers(CAPABILITIES, "a"))).toEqual(
      Object.keys(buildUrlParsers(CAPABILITIES)).map((key) => `a.${key}`),
    );
  });

  test("each provider reads its own keys from one URL", () => {
    const [first, second] = readAll(
      <NuqsTestingAdapter searchParams="?a.f.status.any_of=open&a.q=acme&b.f.status.any_of=done&b.layout=list&q=stray">
        <FilterGridProvider
          def={DEF}
          rows={TEST_ROWS}
          urlPrefix="a"
          columnPersistence={NO_PERSISTENCE}
        >
          <Readout />
        </FilterGridProvider>
        <FilterGridProvider
          def={DEF}
          rows={TEST_ROWS}
          urlPrefix="b"
          columnPersistence={NO_PERSISTENCE}
        >
          <Readout />
        </FilterGridProvider>
      </NuqsTestingAdapter>,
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
    second.sync.navigate(toQueryString(CAPABILITIES, url, "b"), () =>
      toQueryString(CAPABILITIES, url, "b"),
    );
    expect(second.store.getQuery()).toEqual(BASE);
    expect(second.store.getLayout()).toBe("table");
    second.store.dispatch({ type: "setFilter", filter: statusAnyOf(["done"]) });
    first.sync.navigate(toQueryString(CAPABILITIES, url, "a"), () =>
      toQueryString(CAPABILITIES, url, "a"),
    );
    expect(first.store.getQuery()).toEqual({ ...BASE, search: "acme" });
    expect(toQueryString(CAPABILITIES, url, "a")).toBe("q=acme&layout=board");
    expect(toQueryString(CAPABILITIES, url, "b")).toBe("f.status.any_of=done");
    expect(url["a.q"]).toBe("acme");
    expect(url["b.f.status.any_of"]).toEqual(["done"]);
    expect(url.q).toBeUndefined();
  });
});

describe("the actions", () => {
  test("moveRow moves through the board, then reloads the facets, the count and the total", async () => {
    const calls: string[] = [];
    const counting: DataSource = {
      ...source,
      fetchFacets: (query, signal) => {
        calls.push("facets");
        return source.fetchFacets(query, signal);
      },
      fetchCount: (query, exact, signal) => {
        calls.push("count");
        return source.fetchCount(query, exact, signal);
      },
      fetchTotals: (query, signal) => {
        calls.push("total");
        return source.fetchTotals(query, signal);
      },
      changeLane: async (id, to) => {
        calls.push(`move ${id} ${to}`);
        return { ...TEST_ROWS[0], id, status: to };
      },
    };
    const captured: FilterGridActions[] = [];
    function Capture() {
      captured.push(useFilterGridActions());
      return null;
    }
    renderToStaticMarkup(
      <StaticFilterGridProvider
        def={DEF}
        server={toFunctions(counting)}
        queryString=""
        columnPersistence={NO_PERSISTENCE}
      >
        <Capture />
      </StaticFilterGridProvider>,
    );
    const lanes = getLaneQueries(DEF, BASE, counting.capabilities);
    const board = createBoardStore(DEF, counting, lanes ?? new Map());
    const id = String(TEST_ROWS[0].id);
    const moved = await captured[0].moveRow(board, {
      id,
      from: "open",
      to: "done",
      index: 0,
    });
    expect(moved.status).toBe("done");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(calls).toEqual([`move ${id} done`, "facets", "count", "total"]);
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
          queryString="f.region.any_of=north&b.f.region.any_of=south&b.layout=list"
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
          queryString="f.region.any_of=south&layout=list"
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
