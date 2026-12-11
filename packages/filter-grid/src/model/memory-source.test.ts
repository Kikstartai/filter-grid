import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import { matchesFilter } from "./match-row.ts";
import type { GridRow } from "./grid-def.ts";
import type { Filter, QueryState } from "./query-state.ts";
import { TEST_DEF } from "./grid-def.fixture.ts";
import { ALL_FEATURES, createGridSource } from "./data-source.ts";
import {
  createMemorySource,
  encodeMemoryExport,
  EXPORT_CEILING,
  filterRows,
  type MemoryFunctions,
} from "./memory-source.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";
import { defaultQuery } from "./query-actions.ts";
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

async function countRows(memory: MemoryFunctions): Promise<number | null> {
  const answer = await memory.getRows(
    { ...BASE, limit: 0, includeCount: true },
    signal,
  );
  return "count" in answer ? (answer.count ?? null) : null;
}
const source = createMemoryDataSource(TEST_DEF, ROWS);

describe("the in-memory source", () => {
  test("a def with a search field no source can match is refused when the source is made", () => {
    expect(() =>
      createMemoryDataSource(
        { ...TEST_DEF, searchFields: ["created_at"] },
        ROWS,
      ),
    ).toThrow("invalid_search_field grid=things field=created_at");
  });

  test("each total is the sum of the filtered rows", async () => {
    const { totals } = await source.getSummary(
      {
        ...BASE,
        filters: [{ field: "status", op: "in", values: ["done"] }],
      },
      { includeTotals: true },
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

  test("a grid without totals answers none", async () => {
    const bare = createMemoryDataSource(
      { ...TEST_DEF, totalFields: undefined },
      ROWS,
    );
    expect(
      await bare.getSummary(BASE, { includeTotals: true }, signal),
    ).toEqual({
      totals: [],
    });
  });

  test("a status change is kept", async () => {
    const mutable = createMemoryDataSource(TEST_DEF, ROWS);
    const [updated] = await mutable.moveRow({
      key: "00000000-0000-7000-8000-000000000001",
      lane: "done",
      after: null,
      before: null,
      writes: [
        {
          id: "00000000-0000-7000-8000-000000000001",
          expected: null,
          rank: null,
          lane: "done",
        },
      ],
    });
    expect(updated.status).toBe("done");
    const { count } = await mutable.getSummary(
      {
        ...BASE,
        filters: [{ field: "status", op: "in", values: ["done"] }],
      },
      { includeCount: true },
      signal,
    );
    expect(count).toBe(11);
    const answered = await mutable.getLanes(
      BASE,
      ["open"],
      0,
      { includeTransitions: true },
      signal,
    );
    expect(answered.transitions).toEqual([
      ["open", "done"],
      ["done", "open"],
    ]);
  });

  test("options come from the def or from the rows", async () => {
    expect(await source.getOptions("status", { query: "do" }, signal)).toEqual([
      { value: "done", label: "Done" },
    ]);
    const names = await source.getOptions("name", { query: "smith 1" }, signal);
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
    const page = source.listRows(defaultQuery(TEST_DEF), 10, signal);
    const summary = source.getSummary(
      defaultQuery(TEST_DEF),
      { includeCount: true },
      signal,
    );
    resolve([{ id: "a", total: 1 }]);
    expect((await page).rows).toEqual([{ id: "a", total: 1 }]);
    expect(await summary).toEqual({ count: 1 });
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
      getRows: (request, abort) => {
        seen.push(request.filters);
        return functions.getRows(request, abort);
      },
    });
    const filters: Filter[] = [
      { field: "created_at", op: "in_period", period: "today" },
    ];
    await grid.listRows({ ...BASE, filters }, 50, signal);
    expect(seen.map((list) => list.map((filter) => filter.op))).toEqual([
      ["between"],
    ]);
  });

  test("an export past the ceiling is refused with it, and one at the ceiling is sent", () => {
    const columns = ["number"];
    expect(() => encodeMemoryExport(TEST_DEF, ROWS, BASE, columns, 39)).toThrow(
      expect.objectContaining({
        code: "export_too_large",
        params: { limit: 39 },
      }),
    );
    const csv = encodeMemoryExport(TEST_DEF, ROWS, BASE, columns, 40);
    expect(csv.trimEnd().split("\r\n")).toHaveLength(41);
    expect(
      encodeMemoryExport(TEST_DEF, ROWS, BASE, columns, EXPORT_CEILING * 2),
    ).toBe(csv);
    expect(encodeMemoryExport(TEST_DEF, ROWS, BASE, columns, Number.NaN)).toBe(
      csv,
    );
    expect(() =>
      encodeMemoryExport(TEST_DEF, ROWS, BASE, columns, -Infinity),
    ).toThrow(expect.objectContaining({ params: { limit: 0 } }));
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
    const {
      lanes: [page],
    } = await source.getLanes(
      query,
      ["open"],
      1000,
      { includeCounts: true },
      signal,
    );
    expect(page.count).toBe(expected);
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
    expect(await countRows(memory)).toBe(3);
  });

  test("writeRows and deleteRows find a row by its key in any spelling, and one new key given twice is added once", async () => {
    const id = "0193abcd-0000-7000-8000-000000000001";
    const memory = createMemorySource(TEST_DEF, [{ id, status: "open" }]);
    await memory.writeRows([{ id: id.toUpperCase(), status: "done" }]);
    expect(await countRows(memory)).toBe(1);
    const fresh = "0193abcd-0000-7000-8000-000000000002";
    await memory.writeRows([
      { id: fresh, status: "open" },
      { id: fresh, status: "done" },
    ]);
    expect(await countRows(memory)).toBe(2);
    await memory.deleteRows([id.toUpperCase()]);
    expect(await countRows(memory)).toBe(1);
  });

  test("deleteRows removes the rows with the given keys", async () => {
    const memory = createMemorySource(RANKED, held());
    await memory.deleteRows(["a"]);
    expect(await countRows(memory)).toBe(1);
  });
});
