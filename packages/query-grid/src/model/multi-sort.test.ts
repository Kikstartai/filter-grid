import { describe, expect, test } from "bun:test";

import type { NarrowedState, AvailabilityContext } from "./capabilities.ts";
import { listFilterChips } from "./chips.ts";
import { TEST_DEF, TEST_INDEXES } from "./grid-def.fixture.ts";
import type { GridRow, IndexDef, IndexedGridDef } from "./grid-def.ts";
import {
  getIndex,
  gridDefCapabilities,
  indexId,
  isQueryRunnable,
  planQuery,
} from "./indexes.ts";
import { validateDefaultSort } from "./index-rules.ts";
import { createMemorySource } from "./memory-source.ts";
import {
  applyAction,
  defaultQuery,
  explainUnavailable,
  listAvailability,
} from "./query-actions.ts";
import type { QueryState } from "./query-state.ts";
import { normalizeQuery } from "./query-store.ts";
import { decodeQuery, encodeQuery } from "./query-url.ts";
import { validateQueryValues } from "./query-validate.ts";

const COMPOSITE: IndexDef = { filter: [], sort: ["number", "total"] };
const INDEXES: IndexDef[] = [...TEST_INDEXES, COMPOSITE];
const DEF: IndexedGridDef = { ...TEST_DEF, indexes: INDEXES };
const BASE = defaultQuery(DEF);
const CAPABILITIES = gridDefCapabilities(DEF);

function sorted(
  sorts: [string, "asc" | "desc"][],
  query: QueryState = BASE,
): QueryState {
  return {
    ...query,
    sort: sorts.map(([field, direction]) => ({ field, direction })),
  };
}

function context(rows: number | null): AvailabilityContext {
  const basis = CAPABILITIES.narrowBasis(BASE);
  const narrowed: NarrowedState | null =
    rows === null
      ? null
      : {
          limit: 100,
          and: { rows, over: rows > 100, capped: rows > 100 },
          or: null,
          andBasis: basis,
          orBasis: "",
        };
  return {
    capabilities: CAPABILITIES,
    allSearchMatchesLoaded: false,
    narrowed,
  };
}

describe("an index declares a composite order", () => {
  test("the order is part of the index's identity", () => {
    expect(indexId(COMPOSITE)).toBe("|number>total");
    expect(indexId({ filter: [], sort: ["number"] })).toBe("|number");
  });

  test("it answers its columns in one direction, either way", () => {
    for (const direction of ["asc", "desc"] as const) {
      const query = sorted([
        ["number", direction],
        ["total", direction],
      ]);
      expect(getIndex(DEF, query)).toBe(COMPOSITE);
      expect(planQuery(DEF, query)?.narrowed).toBe(false);
    }
  });

  test("it does not answer its first column alone, or mixed directions", () => {
    expect(getIndex(DEF, sorted([["number", "asc"]]))).toBeNull();
    const mixed = sorted([
      ["number", "asc"],
      ["total", "desc"],
    ]);
    expect(getIndex(DEF, mixed)).toBeNull();
    expect(isQueryRunnable(DEF, mixed)).toBe(false);
  });

  test("the capabilities list the order and the columns a further sort takes", () => {
    expect(CAPABILITIES.sortOrders).toEqual([["number", "total"]]);
    expect(CAPABILITIES.sortFields).toContain("number");
    expect(CAPABILITIES.thenByFields).toEqual([
      "number",
      "created_at",
      "total",
      "status",
      "region",
      "name",
    ]);
  });
});

describe("a further sort column with no index", () => {
  const query = sorted([
    ["created_at", "desc"],
    ["total", "asc"],
  ]);

  test("runs over the narrowed set, on the first column's index", () => {
    const plan = planQuery(DEF, query);
    expect(plan?.narrowed).toBe(true);
    expect(plan?.core.sort).toEqual([
      { field: "created_at", direction: "desc" },
    ]);
    expect(CAPABILITIES.isNarrowed(query)).toBe(true);
    expect(CAPABILITIES.canRun(query)).toBe(true);
  });

  test("a text filter with an index joins the narrowed set, so the size probe never reads that index", () => {
    const def: IndexedGridDef = {
      ...DEF,
      indexes: [...INDEXES, { text: "name" }],
    };
    const texted: QueryState = {
      ...query,
      filters: [{ field: "name", op: "contains", value: "acme" }],
    };
    const plan = planQuery(def, texted);
    expect(plan).toMatchObject({ narrowed: true, budgeted: false });
    expect(plan?.core.filters).toEqual([]);
    const alone = planQuery(def, { ...texted, sort: texted.sort.slice(0, 1) });
    expect(alone).toMatchObject({ narrowed: false, budgeted: true });
  });

  test("match any still counts each filter through its own index", () => {
    const either: QueryState = {
      ...query,
      combine: "or",
      filters: [
        { field: "status", op: "any_of", values: ["open"] },
        { field: "region", op: "any_of", values: ["north"] },
      ],
    };
    const plan = planQuery(DEF, either);
    expect(plan?.terms).toHaveLength(2);
    expect(plan?.terms?.every((term) => term.sort.length === 1)).toBe(true);
  });

  test("a range on the first column of a composite order is answered by that index", () => {
    const ranged: QueryState = {
      ...sorted([
        ["number", "asc"],
        ["total", "asc"],
      ]),
      filters: [{ field: "number", op: "between", min: "5", max: "9" }],
    };
    expect(getIndex(DEF, ranged)).toBe(COMPOSITE);
    const plan = planQuery(DEF, ranged);
    expect(plan?.narrowed).toBe(false);
    expect(plan?.core.filters).toHaveLength(1);
    expect(plan?.core.sort).toHaveLength(2);
  });

  test("a nullable, an array or a repeated column is refused", () => {
    expect(
      CAPABILITIES.canRun(
        sorted([
          ["created_at", "desc"],
          ["note", "asc"],
        ]),
      ),
    ).toBe(false);
    expect(
      CAPABILITIES.canRun(
        sorted([
          ["created_at", "desc"],
          ["created_at", "asc"],
        ]),
      ),
    ).toBe(false);
    expect(
      CAPABILITIES.canRun(
        sorted([
          ["created_at", "desc"],
          ["total", "asc"],
          ["number", "asc"],
          ["name", "asc"],
        ]),
      ),
    ).toBe(false);
  });

  test("is available only once the set is known to be small enough", () => {
    expect(listAvailability(DEF, BASE, context(null)).thenBy).toEqual([]);
    expect(listAvailability(DEF, BASE, context(5000)).thenBy).toEqual([]);
    expect(listAvailability(DEF, BASE, context(40)).thenBy).toEqual([
      "number",
      "total",
      "status",
      "region",
      "name",
    ]);
    expect(
      explainUnavailable(
        DEF,
        BASE,
        { kind: "thenBy", field: "total" },
        context(5000),
      ),
    ).toMatchObject({ code: "narrow_first", rows: 5000, capped: true });
  });

  test("addSort appends, turns and is refused past the limit", () => {
    const small = context(40);
    const two = applyAction(
      DEF,
      BASE,
      { type: "addSort", field: "total", direction: "asc" },
      small,
    );
    expect(two.sort).toEqual([
      { field: "created_at", direction: "desc" },
      { field: "total", direction: "asc" },
    ]);
    const turned = applyAction(
      DEF,
      two,
      { type: "addSort", field: "total", direction: "desc" },
      small,
    );
    expect(turned.sort).toEqual([
      { field: "created_at", direction: "desc" },
      { field: "total", direction: "desc" },
    ]);
    const three = applyAction(
      DEF,
      two,
      { type: "addSort", field: "name", direction: "asc" },
      small,
    );
    expect(three.sort).toHaveLength(3);
    const four = applyAction(
      DEF,
      three,
      { type: "addSort", field: "region", direction: "asc" },
      small,
    );
    expect(four).toBe(three);
    expect(
      explainUnavailable(DEF, three, { kind: "thenBy", field: "region" }, small)
        .code,
    ).toBe("sort_limit");
  });

  test("removeSort drops one column, and the first promotes the next", () => {
    const small = context(40);
    const two = sorted([
      ["created_at", "desc"],
      ["total", "asc"],
    ]);
    expect(
      applyAction(DEF, two, { type: "removeSort", field: "total" }, small).sort,
    ).toEqual([{ field: "created_at", direction: "desc" }]);
    const promoted = applyAction(
      DEF,
      two,
      { type: "removeSort", field: "created_at" },
      small,
    );
    expect(promoted.sort).toEqual([{ field: "total", direction: "asc" }]);
  });
});

describe("the sort action reaches a declared order", () => {
  test("a column only a composite index sorts brings the rest of its order", () => {
    const next = applyAction(
      DEF,
      BASE,
      { type: "setSort", field: "number", direction: "asc" },
      context(null),
    );
    expect(next.sort).toEqual([
      { field: "number", direction: "asc" },
      { field: "total", direction: "asc" },
    ]);
    expect(listAvailability(DEF, BASE, context(null)).sorts).toContain(
      "number",
    );
  });

  test("turning the first column turns the whole order when only that runs", () => {
    const composite = sorted([
      ["number", "asc"],
      ["total", "asc"],
    ]);
    const turned = applyAction(
      DEF,
      composite,
      { type: "addSort", field: "number", direction: "desc" },
      context(null),
    );
    expect(turned.sort).toEqual([
      { field: "number", direction: "desc" },
      { field: "total", direction: "desc" },
    ]);
  });

  test("a plain sort clears the further columns", () => {
    const next = applyAction(
      DEF,
      sorted([
        ["number", "asc"],
        ["total", "asc"],
      ]),
      { type: "setSort", field: "total", direction: "desc" },
      context(null),
    );
    expect(next.sort).toEqual([{ field: "total", direction: "desc" }]);
  });
});

describe("the sort in the URL, the validator and the chips", () => {
  const query = sorted([
    ["number", "asc"],
    ["total", "desc"],
  ]);

  test("the URL lists every column and reads back the same", () => {
    const params = encodeQuery(DEF, query);
    expect(params.get("sort")).toBe("number.asc,total.desc");
    expect(decodeQuery(DEF, params)).toEqual(query);
    expect(decodeQuery(DEF, new URLSearchParams("")).sort).toEqual(
      DEF.defaultSort,
    );
    expect(
      encodeQuery(
        DEF,
        sorted([
          ["created_at", "desc"],
          ["total", "asc"],
        ]),
      ).get("sort"),
    ).toBe("created_at.desc,total.asc");
  });

  test("the validator refuses too many, unknown and repeated columns", () => {
    expect(validateQueryValues(DEF, query)).toBeNull();
    expect(
      validateQueryValues(
        DEF,
        sorted([
          ["number", "asc"],
          ["total", "asc"],
          ["name", "asc"],
          ["region", "asc"],
        ]),
      ),
    ).toEqual({ code: "too_many_sorts", params: { max: 3 } });
    expect(
      validateQueryValues(
        DEF,
        sorted([
          ["number", "asc"],
          ["nope", "asc"],
        ]),
      ),
    ).toEqual({ code: "unknown_field", params: { field: "nope" } });
    expect(
      validateQueryValues(
        DEF,
        sorted([
          ["number", "asc"],
          ["number", "desc"],
        ]),
      ),
    ).toEqual({ code: "invalid_value", params: { field: "number" } });
  });

  test("the sort chip carries the further columns and clears them all", () => {
    const chip = listFilterChips(DEF, query).find(
      (item) => item.kind === "sort",
    );
    expect(chip).toMatchObject({
      sort: query.sort,
      clear: { type: "resetSort" },
    });
    const idle = listFilterChips(
      DEF,
      sorted([
        ["created_at", "desc"],
        ["total", "asc"],
      ]),
    ).find((item) => item.kind === "sort");
    expect(idle?.clear).not.toBeNull();
  });
});

describe("the in-memory source sorts by several columns", () => {
  const rows: GridRow[] = [
    { id: "a", number: 2, total: 100, name: "x" },
    { id: "b", number: 1, total: 300, name: "y" },
    { id: "c", number: 2, total: 300, name: "z" },
    { id: "d", number: 1, total: 100, name: "w" },
    { id: "e", number: 2, total: 300, name: "v" },
  ];
  const source = createMemorySource(TEST_DEF, rows);
  const signal = new AbortController().signal;
  const ids = async (query: QueryState) =>
    (await source.fetchPage(query, 10, signal)).rows.map((row) => row.id);

  test("each column keeps its own direction and the key breaks ties the first column's way", async () => {
    expect(
      await ids(
        sorted([
          ["number", "asc"],
          ["total", "desc"],
        ]),
      ),
    ).toEqual(["b", "d", "c", "e", "a"]);
    expect(
      await ids(
        sorted([
          ["number", "desc"],
          ["total", "desc"],
        ]),
      ),
    ).toEqual(["e", "c", "a", "b", "d"]);
    expect(
      await ids(
        sorted([
          ["total", "asc"],
          ["number", "desc"],
          ["name", "asc"],
        ]),
      ),
    ).toEqual(["a", "d", "e", "c", "b"]);
  });

  test("every field is a further sort column and none needs a narrowed set", () => {
    const { capabilities } = source;
    expect(capabilities.thenByFields).toContain("note");
    expect(
      capabilities.canRun(
        sorted([
          ["number", "asc"],
          ["note", "desc"],
        ]),
      ),
    ).toBe(true);
    expect(
      capabilities.isNarrowed(
        sorted([
          ["number", "asc"],
          ["note", "desc"],
        ]),
      ),
    ).toBe(false);
  });
});

describe("a default order of several columns", () => {
  const ORDER = [
    { field: "number", direction: "asc" as const },
    { field: "total", direction: "asc" as const },
  ];
  const BY_ORDER: IndexedGridDef = { ...DEF, defaultSort: ORDER };
  const start = defaultQuery(BY_ORDER);
  const open: AvailabilityContext = {
    capabilities: gridDefCapabilities(BY_ORDER),
    allSearchMatchesLoaded: false,
  };

  test("the grid starts in the whole order, and the URL leaves it out", () => {
    expect(start.sort).toEqual(ORDER);
    expect(getIndex(BY_ORDER, start)).toBe(COMPOSITE);
    expect(encodeQuery(BY_ORDER, start).has("sort")).toBe(false);
    expect(decodeQuery(BY_ORDER, new URLSearchParams("")).sort).toEqual(ORDER);
  });

  test("the chip clears back to the whole order", () => {
    const sortChip = (query: QueryState) =>
      listFilterChips(BY_ORDER, query).find((item) => item.kind === "sort");
    expect(sortChip(start)?.clear).toBeNull();
    const moved = applyAction(
      BY_ORDER,
      start,
      { type: "setSort", field: "created_at", direction: "desc" },
      open,
    );
    expect(moved.sort).toEqual([{ field: "created_at", direction: "desc" }]);
    expect(sortChip(moved)?.clear).toEqual({ type: "resetSort" });
    expect(
      applyAction(BY_ORDER, moved, { type: "resetSort" }, open).sort,
    ).toEqual(ORDER);
  });

  test("a search that cannot keep an order falls back to the whole order", () => {
    const moved = {
      ...start,
      sort: [{ field: "created_at", direction: "desc" as const }],
    };
    const unordered: AvailabilityContext = {
      ...open,
      capabilities: { ...open.capabilities, searchIsOrdered: false },
    };
    const searched = applyAction(
      BY_ORDER,
      moved,
      { type: "setSearch", value: "acme" },
      unordered,
    );
    expect(searched.sort).toEqual(ORDER);
    expect(
      applyAction(
        BY_ORDER,
        { ...searched, sort: moved.sort },
        { type: "setSort", ...ORDER[0] },
        unordered,
      ).sort,
    ).toEqual(ORDER);
  });

  test("removing the only column left falls back to the whole order", () => {
    const moved = {
      ...start,
      sort: [{ field: "created_at", direction: "desc" as const }],
    };
    expect(
      applyAction(
        BY_ORDER,
        moved,
        { type: "removeSort", field: "created_at" },
        open,
      ).sort,
    ).toEqual(ORDER);
  });

  test("a server grid takes the order only when it runs one way and an unfiltered index matches it exactly", () => {
    expect(validateDefaultSort(BY_ORDER)).toEqual([]);
    expect(
      validateDefaultSort({
        ...BY_ORDER,
        defaultSort: [ORDER[0], { field: "total", direction: "desc" }],
      }),
    ).toEqual([
      {
        code: "default_sort_mixed_direction",
        params: { path: "defaultSort", field: "total" },
      },
    ]);
    expect(
      validateDefaultSort({ ...BY_ORDER, defaultSort: ORDER.slice(0, 1) }),
    ).toEqual([
      {
        code: "default_sort_no_index",
        params: { path: "defaultSort", value: "number" },
      },
    ]);
    expect(validateDefaultSort({ ...BY_ORDER, defaultSort: [] })).toEqual([
      { code: "default_sort_empty", params: { path: "defaultSort" } },
    ]);
    expect(
      validateDefaultSort({
        ...BY_ORDER,
        defaultSort: [{ field: "gone", direction: "asc" }],
      }),
    ).toEqual([
      {
        code: "index_unknown_field",
        params: { path: "defaultSort.0", field: "gone" },
      },
    ]);
  });

  test("an empty sort runs on no source, so a query from outside falls back to the default", () => {
    const empty = { ...start, sort: [] };
    expect(open.capabilities.canRun(empty)).toBe(false);
    expect(createMemorySource(TEST_DEF, []).capabilities.canRun(empty)).toBe(
      false,
    );
    expect(normalizeQuery(BY_ORDER, open.capabilities, empty).sort).toEqual(
      ORDER,
    );
  });
});
