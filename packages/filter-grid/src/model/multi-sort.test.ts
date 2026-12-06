import { describe, expect, test } from "bun:test";

import type { DataSourceCapabilities } from "./capabilities.ts";
import { listFilterChips } from "./chips.ts";
import { TEST_DEF, TEST_FORMAT } from "./grid-def.fixture.ts";
import type { GridRow } from "./grid-def.ts";
import { listGridCapabilities } from "./capabilities.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";
import {
  applyAction,
  defaultQuery,
  explainUnavailable,
} from "./query-actions.ts";
import type { QueryState } from "./query-state.ts";
import { normalizeQuery } from "./query-store.ts";
import { decodeQuery, encodeQuery } from "./query-url.ts";
import { validateQueryValues } from "./query-validate.ts";

const DEF = TEST_DEF;
const BASE = defaultQuery(DEF);
const CAPABILITIES = listGridCapabilities(DEF);
const ON = CAPABILITIES;

function sorted(
  sorts: [string, "asc" | "desc"][],
  query: QueryState = BASE,
): QueryState {
  return {
    ...query,
    sort: sorts.map(([field, direction]) => ({ field, direction })),
  };
}

describe("a further sort column", () => {
  test("a repeated column or a fourth is refused", () => {
    expect(
      CAPABILITIES.allows(
        sorted([
          ["created_at", "desc"],
          ["created_at", "asc"],
        ]),
      ),
    ).toBe(false);
    expect(
      CAPABILITIES.allows(
        sorted([
          ["created_at", "desc"],
          ["total", "asc"],
          ["number", "asc"],
          ["name", "asc"],
        ]),
      ),
    ).toBe(false);
  });

  test("addSort appends, turns and is refused past the limit", () => {
    const small = ON;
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
      { type: "addSort", field: "status", direction: "asc" },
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
      explainUnavailable(three, { type: "thenBy", field: "region" }).code,
    ).toBe("sort_limit");
  });

  test("removeSort drops one column, and the first promotes the next", () => {
    const small = ON;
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
    const chip = listFilterChips(DEF, query, TEST_FORMAT).find(
      (item) => item.type === "sort",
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
      TEST_FORMAT,
    ).find((item) => item.type === "sort");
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
  const source = createMemoryDataSource(TEST_DEF, rows);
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

  test("every field is a further sort column", () => {
    const { capabilities } = source;
    expect(capabilities.thenByFields).toContain("note");
    expect(
      capabilities.allows(
        sorted([
          ["number", "asc"],
          ["note", "desc"],
        ]),
      ),
    ).toBe(true);
  });
});

describe("a default order of several columns", () => {
  const ORDER = [
    { field: "number", direction: "asc" as const },
    { field: "total", direction: "asc" as const },
  ];
  const BY_ORDER = { ...DEF, defaultSort: ORDER };
  const start = defaultQuery(BY_ORDER);
  const open: DataSourceCapabilities = listGridCapabilities(BY_ORDER);

  test("the grid starts in the whole order, and the URL leaves it out", () => {
    expect(start.sort).toEqual(ORDER);
    expect(open.allows(start)).toBe(true);
    expect(encodeQuery(BY_ORDER, start).has("sort")).toBe(false);
    expect(decodeQuery(BY_ORDER, new URLSearchParams("")).sort).toEqual(ORDER);
  });

  test("the chip clears back to the whole order", () => {
    const sortChip = (query: QueryState) =>
      listFilterChips(BY_ORDER, query, TEST_FORMAT).find(
        (item) => item.type === "sort",
      );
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

  test("an empty sort runs on no source, so a query from outside falls back to the default", () => {
    const empty = { ...start, sort: [] };
    expect(open.allows(empty)).toBe(false);
    expect(
      createMemoryDataSource(TEST_DEF, []).capabilities.allows(empty),
    ).toBe(false);
    expect(normalizeQuery(BY_ORDER, open, empty).sort).toEqual(ORDER);
  });
});
