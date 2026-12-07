import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import { matchesFilter } from "./match-row.ts";
import type { GridRow } from "./grid-def.ts";
import type { Filter, QueryState } from "./query-state.ts";
import { TEST_DEF } from "./grid-def.fixture.ts";
import { ALL_FEATURES, createGridSource } from "./data-source.ts";
import { createMemorySource, filterRows } from "./memory-source.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";
import { defaultQuery } from "./query-actions.ts";
import { buildExportQuery, EXPORT_CEILING } from "./query-object.ts";
import {
  arbitraryFilter,
  arbitraryRows,
  arbitrarySearch,
  FC_PARAMS,
  FC_TIMEOUT,
  getWideField,
  WIDE_DEF,
} from "./query.fixture.ts";

const ROWS: GridRow[] = Array.from({ length: 40 }, (_, index) => ({
  id: `00000000-0000-7000-8000-0000000000${String(index).padStart(2, "0")}`,
  number: 1000 + index,
  created_at: new Date(Date.UTC(2026, 0, 1 + index)).toISOString(),
  total: (index + 1) * 100,
  status: index % 4 === 0 ? "done" : "open",
  region: index % 2 === 0 ? "north" : "south",
  name: index % 5 === 0 ? `Smith ${index}` : `Jones ${index}`,
  note: index % 10 === 0 ? "fragile" : null,
}));

const BASE = defaultQuery(TEST_DEF);
const signal = new AbortController().signal;
const source = createMemoryDataSource(TEST_DEF, ROWS);

describe("the in-memory source", () => {
  test("it filters, sorts and pages", async () => {
    const query: QueryState = {
      ...BASE,
      filters: [
        { field: "status", op: "in", values: ["open"] },
        { field: "region", op: "in", values: ["south"] },
        { field: "total", op: "between", min: "500", max: "2000" },
      ],
      sort: [{ field: "total", direction: "desc" }],
    };
    const first = await source.fetchPage(query, 3, signal);
    expect(first.rows.map((row) => row.total)).toEqual([2000, 1800, 1600]);
    expect(first.nextCursor).not.toBeNull();
    const second = await source.fetchPage(
      { ...query, cursor: first.nextCursor },
      3,
      signal,
    );
    expect(second.rows.map((row) => row.total)).toEqual([1400, 1200, 1000]);
  });

  test("nulls sort last and ties break on the key", async () => {
    const page = await source.fetchPage(
      { ...BASE, sort: [{ field: "note", direction: "asc" }] },
      5,
      signal,
    );
    expect(page.rows.map((row) => row.id)).toEqual([
      "00000000-0000-7000-8000-000000000000",
      "00000000-0000-7000-8000-000000000010",
      "00000000-0000-7000-8000-000000000020",
      "00000000-0000-7000-8000-000000000030",
      "00000000-0000-7000-8000-000000000001",
    ]);
  });

  test("the search matches across its columns", async () => {
    const byName = await source.fetchCount(
      { ...BASE, search: "SMITH" },
      signal,
    );
    expect(byName).toEqual(8);
    const byNumber = await source.fetchPage(
      { ...BASE, search: "1017" },
      10,
      signal,
    );
    expect(byNumber.rows.map((row) => row.id)).toEqual([
      "00000000-0000-7000-8000-000000000017",
    ]);
    const across = await source.fetchCount(
      { ...BASE, search: "5 1005" },
      signal,
    );
    expect(across).toBe(1);
    const reversed = await source.fetchCount(
      { ...BASE, search: "  1005   smith " },
      signal,
    );
    expect(reversed).toBe(1);
    const missing = await source.fetchCount(
      { ...BASE, search: "smith 1017" },
      signal,
    );
    expect(missing).toBe(0);
  });

  test("a def with a search field no source can match is refused when the source is made", () => {
    expect(() =>
      createMemoryDataSource(
        { ...TEST_DEF, searchFields: ["created_at"] },
        ROWS,
      ),
    ).toThrow("invalid_search_field grid=things field=created_at");
  });

  test("each total is the sum of the filtered rows", async () => {
    const totals = await source.fetchTotals(
      {
        ...BASE,
        filters: [{ field: "status", op: "in", values: ["done"] }],
      },
      signal,
    );
    const done = [0, 4, 8, 12, 16, 20, 24, 28, 32, 36];
    expect(totals).toEqual([
      {
        field: "total",
        available: true,
        sum: done.reduce((sum, index) => sum + (index + 1) * 100, 0),
        rows: 10,
      },
      {
        field: "number",
        available: true,
        sum: done.reduce((sum, index) => sum + 1000 + index, 0),
        rows: 10,
      },
    ]);
  });

  test("facet counts follow the other filters, not the facet itself, and count only the named fields", async () => {
    const facets = await source.fetchFacets(
      {
        ...BASE,
        filters: [
          { field: "status", op: "in", values: ["done"] },
          { field: "region", op: "in", values: ["north"] },
        ],
      },
      ["status"],
      signal,
    );
    expect(facets.every((facet) => facet.field === "status")).toBe(true);
    expect(
      Object.fromEntries(
        facets
          .filter((facet) => facet.field === "status")
          .map((facet) => [facet.value, facet.count]),
      ),
    ).toEqual({ done: 10, open: 10 });
    const done = facets.find((facet) => facet.value === "done");
    const rows = ROWS.filter(
      (row) => row.status === "done" && row.region === "north",
    );
    expect(done?.sums).toEqual({
      total: rows.reduce((sum, row) => sum + Number(row.total), 0),
      number: rows.reduce((sum, row) => sum + Number(row.number), 0),
    });
  });

  test("several values of one field match any of them", async () => {
    const either = await source.fetchCount(
      {
        ...BASE,
        filters: [
          { field: "status", op: "in", values: ["open", "done"] },
          { field: "region", op: "in", values: ["north"] },
        ],
      },
      signal,
    );
    expect(either).toBe(20);
    const facets = await source.fetchFacets(
      {
        ...BASE,
        filters: [{ field: "status", op: "in", values: ["open", "done"] }],
      },
      ["status"],
      signal,
    );
    expect(
      facets
        .filter((facet) => facet.field === "status")
        .reduce((sum, facet) => sum + facet.count, 0),
    ).toBe(40);
  });

  test("each field with options gets its own counts, following the others' filters", async () => {
    const both = createMemoryDataSource(TEST_DEF, ROWS);
    const facets = await both.fetchFacets(
      {
        ...BASE,
        filters: [
          { field: "status", op: "in", values: ["done"] },
          { field: "region", op: "in", values: ["north"] },
        ],
      },
      ["region", "status"],
      signal,
    );
    const countOf = (field: string, value: string) =>
      ROWS.filter(
        (row) =>
          row[field] === value &&
          (field === "status" ? row.region === "north" : row.status === "done"),
      ).length;
    expect(
      facets.map((facet) => [facet.field, facet.value, facet.count]).sort(),
    ).toEqual(
      [
        ["region", "north", countOf("region", "north")],
        ["region", "south", countOf("region", "south")],
        ["status", "done", countOf("status", "done")],
        ["status", "open", countOf("status", "open")],
      ].filter(([, , count]) => count !== 0),
    );
    expect(
      await createMemoryDataSource(
        {
          ...TEST_DEF,
          fields: TEST_DEF.fields.filter((field) => !field.options),
          groups: [],
        },
        ROWS,
      ).fetchFacets(BASE, [], signal),
    ).toEqual([]);
  });

  test("a grid without totals answers none", async () => {
    const bare = createMemoryDataSource(
      { ...TEST_DEF, totalFields: undefined },
      ROWS,
    );
    expect(await bare.fetchTotals(BASE, signal)).toEqual([]);
  });

  test("a status change is kept", async () => {
    const mutable = createMemoryDataSource(TEST_DEF, ROWS);
    const [updated] = await mutable.changeLane([
      {
        id: "00000000-0000-7000-8000-000000000001",
        expected: null,
        rank: null,
        lane: "done",
      },
    ]);
    expect(updated.status).toBe("done");
    const count = await mutable.fetchCount(
      {
        ...BASE,
        filters: [{ field: "status", op: "in", values: ["done"] }],
      },
      signal,
    );
    expect(count).toBe(11);
    expect(await mutable.fetchTransitions(signal)).toEqual([
      ["open", "done"],
      ["done", "open"],
    ]);
  });

  test("options come from the def or from the rows", async () => {
    expect(
      await source.fetchOptions("status", { query: "do" }, signal),
    ).toEqual([{ value: "done", label: "Done" }]);
    const names = await source.fetchOptions(
      "name",
      { query: "smith 1" },
      signal,
    );
    expect(names.map((option) => option.value)).toEqual([
      "Smith 10",
      "Smith 15",
    ]);
  });
});

const WIDE_BASE = defaultQuery(WIDE_DEF);

function filterOne(rows: GridRow[], filter: Filter): GridRow[] {
  return filterRows(WIDE_DEF, rows, { ...WIDE_BASE, filters: [filter] });
}

describe("filter rows properties", () => {
  test(
    "one filter keeps exactly the rows whose cell it matches, in their order",
    () => {
      fc.assert(
        fc.property(arbitraryRows, arbitraryFilter, (rows, filter) => {
          const field = getWideField(filter.field);
          expect(filterOne(rows, filter)).toEqual(
            rows.filter((row) => matchesFilter(field, filter, row[field.key])),
          );
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "match all keeps the rows every filter keeps, and match any the rows some filter keeps",
    () => {
      const filters = fc.array(arbitraryFilter, { minLength: 1, maxLength: 4 });
      fc.assert(
        fc.property(arbitraryRows, filters, (rows, list) => {
          const kept = list.map((filter) => filterOne(rows, filter));
          const all = filterRows(WIDE_DEF, rows, {
            ...WIDE_BASE,
            filters: list,
          });
          const any = filterRows(WIDE_DEF, rows, {
            ...WIDE_BASE,
            filters: list,
            combine: "or",
          });
          expect(all).toEqual(
            rows.filter((row) => kept.every((each) => each.includes(row))),
          );
          expect(any).toEqual(
            rows.filter((row) => kept.some((each) => each.includes(row))),
          );
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "a search only removes rows",
    () => {
      fc.assert(
        fc.property(
          arbitraryRows,
          fc.array(arbitraryFilter, { maxLength: 2 }),
          arbitrarySearch,
          (rows, filters, search) => {
            const query = { ...WIDE_BASE, filters };
            const def = { ...WIDE_DEF, searchFields: ["name", "note"] };
            const without = filterRows(def, rows, query);
            const searched = filterRows(def, rows, { ...query, search });
            expect(searched.every((row) => without.includes(row))).toBe(true);
          },
        ),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});

describe("rows still on their way", () => {
  test("every read waits for them, then answers as an array would", async () => {
    let resolve: (rows: GridRow[]) => void = () => undefined;
    const pending = new Promise<GridRow[]>((done) => {
      resolve = done;
    });
    const source = createMemoryDataSource(TEST_DEF, pending);
    const page = source.fetchPage(defaultQuery(TEST_DEF), 10, signal);
    const count = source.fetchCount(defaultQuery(TEST_DEF), signal);
    resolve([{ id: "a", total: 1 }]);
    expect((await page).rows).toEqual([{ id: "a", total: 1 }]);
    expect(await count).toEqual(1);
    expect(source.capabilities.holdsAllRows).toBe(true);
  });
});

describe("the memory grid functions", () => {
  test("they supply every grid function", () => {
    const functions = createMemorySource(TEST_DEF, ROWS);
    const grid = createGridSource(TEST_DEF, functions, { holdsAllRows: true });
    expect(grid.features).toEqual(ALL_FEATURES);
    expect(grid.capabilities.holdsAllRows).toBe(true);
    expect(
      createGridSource(TEST_DEF, functions).capabilities.holdsAllRows,
    ).toBe(false);
  });

  test("a literal filter reaches them already literal", async () => {
    const functions = createMemorySource(TEST_DEF, ROWS);
    const seen: Filter[][] = [];
    const grid = createGridSource(TEST_DEF, {
      ...functions,
      rows: (query, abort) => {
        seen.push(query.filters);
        return functions.rows(query, abort);
      },
    });
    const filters: Filter[] = [
      { field: "status", op: "none_of", values: ["open"] },
    ];
    const page = await grid.fetchPage({ ...BASE, filters }, 50, signal);
    expect(seen).toEqual([[{ field: "status", op: "in", values: ["done"] }]]);
    expect(page.rows.every((row) => row.status === "done")).toBe(true);
  });

  test("an export past the ceiling is refused with it, and one at the ceiling is sent", async () => {
    const lowered = createMemorySource(TEST_DEF, ROWS, { exportCeiling: 39 });
    await expect(
      lowered.export({ ...BASE, columns: ["number"] }, signal),
    ).rejects.toMatchObject({
      code: "export_too_large",
      params: { limit: 39 },
    });
    const exact = createMemorySource(TEST_DEF, ROWS, { exportCeiling: 40 });
    const csv = await exact.export({ ...BASE, columns: ["number"] }, signal);
    expect(csv.trimEnd().split("\r\n")).toHaveLength(41);
    const raised = createMemorySource(TEST_DEF, ROWS, {
      exportCeiling: EXPORT_CEILING * 2,
    });
    expect(
      buildExportQuery(TEST_DEF, BASE, null, EXPORT_CEILING * 2).rows.limit,
    ).toBe(EXPORT_CEILING);
    expect(await raised.export({ ...BASE, columns: ["number"] }, signal)).toBe(
      csv,
    );
  });
});

describe("lane reads under Match any", () => {
  test("the lanes asked for are ANDed with the query's other filters, which keep their Match any", async () => {
    const source = createMemoryDataSource(TEST_DEF, ROWS);
    const signal = new AbortController().signal;
    const query: QueryState = {
      ...defaultQuery(TEST_DEF),
      combine: "or",
      filters: [
        { field: "region", op: "in", values: ["north"] },
        { field: "name", op: "contains", value: "Smith" },
        { field: "status", op: "in", values: ["done"] },
      ],
    };
    const expected = ROWS.filter(
      (row) =>
        row.status === "open" &&
        (row.region === "north" || String(row.name).startsWith("Smith")),
    ).length;
    const [counted] = await source.fetchLaneCounts(query, ["open"], signal);
    expect(counted.count).toBe(expected);
    const [page] = await source.fetchLaneRows(query, ["open"], 1000, signal);
    expect(page.rows).toHaveLength(expected);
  });
});

describe("the application's writes to a memory source", () => {
  const RANKED = { ...TEST_DEF, reorderField: "rank" };
  const held = (): GridRow[] => [
    { id: "a", status: "open", rank: 1 },
    { id: "b", status: "done", rank: 2 },
  ];

  test("writeRows replaces a row by key, adds a new one with the next rank, and returns both as held", async () => {
    const memory = createMemorySource(RANKED, held());
    const written = await memory.writeRows([
      { id: "b", status: "open" },
      { id: "c", status: "open" },
    ]);
    expect(written).toEqual([
      { id: "b", status: "open", rank: 2 },
      { id: "c", status: "open", rank: 3 },
    ]);
    expect(await memory.count(BASE, signal)).toBe(3);
  });

  test("writeRows and deleteRows find a row by its key in any spelling, and one new key given twice is added once", async () => {
    const id = "0193abcd-0000-7000-8000-000000000001";
    const memory = createMemorySource(TEST_DEF, [{ id, status: "open" }]);
    await memory.writeRows([{ id: id.toUpperCase(), status: "done" }]);
    expect(await memory.count(BASE, signal)).toBe(1);
    const fresh = "0193abcd-0000-7000-8000-000000000002";
    await memory.writeRows([
      { id: fresh, status: "open" },
      { id: fresh, status: "done" },
    ]);
    expect(await memory.count(BASE, signal)).toBe(2);
    await memory.deleteRows([id.toUpperCase()]);
    expect(await memory.count(BASE, signal)).toBe(1);
  });

  test("deleteRows removes the rows with the given keys", async () => {
    const memory = createMemorySource(RANKED, held());
    await memory.deleteRows(["a"]);
    expect(await memory.count(BASE, signal)).toBe(1);
  });
});
