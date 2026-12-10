import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import { decimalOf, formatDecimal } from "./decimal.ts";
import { TEST_DEF } from "./grid-def.fixture.ts";
import { getSortField, type BaseGridDef, type GridRow } from "./grid-def.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";
import { isPlannedMove, MOVE_WRITES_MAX } from "./move-check.ts";
import { applyAction, defaultQuery } from "./query-actions.ts";
import { PAGE_LIMIT_MAX } from "./query-object.ts";
import { planRowMove } from "./row-move.ts";
import type { DataSource } from "./data-source.ts";
import {
  canReorder,
  isManualOrder,
  manualOrderAction,
  numberRows,
  ORDER_DIGITS,
  placeBetween,
  reorderRows,
  resolveReorderState,
  resolveRowMove,
  spreadRank,
} from "./reorder.ts";

const DEF: BaseGridDef = {
  ...TEST_DEF,
  reorderField: "position",
  fields: TEST_DEF.fields.map((field) =>
    field.key === "id" ? { ...field, type: "text" } : field,
  ),
};
const MANUAL = {
  ...defaultQuery(DEF),
  sort: [{ field: "position", direction: "asc" as const }],
};

function rows(): GridRow[] {
  return ["a", "b", "c", "d", "e"].map((id, at) => ({
    id,
    position: at + 1,
    status: at % 2 === 0 ? "open" : "done",
  }));
}

function orderOf(list: GridRow[]): string[] {
  return [...list]
    .sort(
      (a, b) =>
        Number(a.position) - Number(b.position) ||
        (String(a.id) < String(b.id) ? -1 : 1),
    )
    .map((row) => String(row.id));
}

function apply(list: GridRow[], changed: GridRow[]): GridRow[] {
  const byId = new Map(changed.map((row) => [row.id, row]));
  return list.map((row) => byId.get(row.id) ?? row);
}

describe("the reorder column", () => {
  test("only a def naming a column that is no field reorders", () => {
    expect(canReorder(TEST_DEF)).toBe(false);
    expect(canReorder(DEF)).toBe(true);
    expect(canReorder({ ...TEST_DEF, reorderField: "number" })).toBe(false);
  });

  test("it sorts as a hidden decimal and is no field", () => {
    expect(getSortField(DEF, "position")).toMatchObject({
      type: "decimal",
      hidden: true,
    });
    expect(DEF.fields.some((field) => field.key === "position")).toBe(false);
  });

  test("manual order is the column ascending and nothing else", () => {
    expect(isManualOrder(DEF, MANUAL)).toBe(true);
    expect(isManualOrder(DEF, defaultQuery(DEF))).toBe(false);
    expect(
      isManualOrder(DEF, {
        ...MANUAL,
        sort: [{ field: "position", direction: "desc" }],
      }),
    ).toBe(false);
    expect(
      isManualOrder(DEF, {
        ...MANUAL,
        sort: [...MANUAL.sort, { field: "total", direction: "asc" }],
      }),
    ).toBe(false);
  });

  test("the switch action sorts by the column ascending alone", () => {
    const action = manualOrderAction(DEF);
    expect(action).toEqual({
      type: "setSort",
      field: "position",
      direction: "asc",
    });
    expect(manualOrderAction(TEST_DEF)).toBeNull();
    const sorted = {
      ...defaultQuery(DEF),
      sort: [
        { field: "created_at", direction: "desc" as const },
        { field: "total", direction: "asc" as const },
      ],
    };
    const context = createMemoryDataSource(DEF, rows()).capabilities;
    const next = action ? applyAction(DEF, sorted, action, context) : sorted;
    expect(isManualOrder(DEF, next)).toBe(true);
  });
});

describe("the reorder state", () => {
  test("manual order is ready, a paged or filtered list included", () => {
    expect(resolveReorderState(DEF, MANUAL, true)).toEqual({
      mode: "ready",
      problem: null,
    });
    expect(
      resolveReorderState(
        DEF,
        {
          ...MANUAL,
          filters: [{ field: "status", op: "in", values: ["open"] }],
        },
        true,
      )?.mode,
    ).toBe("ready");
  });

  test("any other sort switches to manual order, unless the source cannot sort by the column", () => {
    expect(resolveReorderState(DEF, defaultQuery(DEF), true)).toEqual({
      mode: "switch",
      problem: null,
    });
    expect(resolveReorderState(DEF, defaultQuery(DEF), false)).toEqual({
      mode: "unavailable",
      problem: { code: "reorder_unsortable", params: { field: "position" } },
    });
  });

  test("a grouped list is unavailable, and a def with no column has no state", () => {
    expect(
      resolveReorderState(DEF, { ...MANUAL, group: ["status"] }, true),
    ).toEqual({
      mode: "unavailable",
      problem: { code: "reorder_grouped", params: { field: "position" } },
    });
    expect(resolveReorderState(TEST_DEF, MANUAL, true)).toBeNull();
  });
});

describe("placeBetween", () => {
  test("halfway between two neighbours, one past an end, and 1 alone", () => {
    expect(placeBetween(1, 2)).toBe(1.5);
    expect(placeBetween(2.5, null)).toBe(3);
    expect(placeBetween(null, 2.5)).toBe(2);
    expect(placeBetween(null, 1)).toBe(0);
    expect(placeBetween(null, null)).toBe(1);
  });

  test("a gap too small to tell apart is null", () => {
    expect(placeBetween(1, 1)).toBeNull();
    expect(placeBetween(1, 1 + 1e-15)).toBeNull();
  });

  test("a value it gives lies strictly between and prints back exactly", () => {
    const short = fc
      .integer({ min: -1_000_000, max: 1_000_000 })
      .chain((whole) =>
        fc.integer({ min: 0, max: 999_999 }).map((part) => whole + part / 1e6),
      );
    fc.assert(
      fc.property(short, short, (x, y) => {
        const [prev, next] = x < y ? [x, y] : [y, x];
        const value = placeBetween(prev, next);
        if (value === null) {
          return prev === next;
        }
        return (
          prev < value &&
          value < next &&
          Number(value.toPrecision(ORDER_DIGITS)) === value &&
          Number(String(value)) === value
        );
      }),
    );
  });

  test("halving one gap runs out within a bounded number of moves", () => {
    let next = 2;
    let moves = 0;
    for (;;) {
      const value = placeBetween(1, next);
      if (value === null) {
        break;
      }
      expect(value).toBeLessThan(next);
      next = value;
      moves += 1;
    }
    expect(moves).toBeGreaterThan(30);
    expect(moves).toBeLessThan(60);
  });
});

describe("a move between two orders", () => {
  test("names the row, its new place and its new neighbours", () => {
    expect(resolveRowMove(["a", "b", "c", "d"], ["b", "c", "a", "d"])).toEqual({
      id: "a",
      index: 2,
      after: "c",
      before: "d",
    });
    expect(resolveRowMove(["a", "b", "c", "d"], ["d", "a", "b", "c"])).toEqual({
      id: "d",
      index: 0,
      after: null,
      before: "a",
    });
    expect(resolveRowMove(["a", "b", "c"], ["a", "c", "b"])).toMatchObject({
      index: 2,
      after: "c",
      before: null,
    });
  });

  test("the same order, or one that is no single move, is no move", () => {
    expect(resolveRowMove(["a", "b"], ["a", "b"])).toBeNull();
    expect(
      resolveRowMove(["a", "b", "c", "d"], ["d", "c", "b", "a"]),
    ).toBeNull();
    expect(resolveRowMove(["a", "b"], ["a"])).toBeNull();
  });
});

describe("the order values after a move", () => {
  test("only the moved row is written, halfway between its new neighbours", () => {
    const changed = reorderRows("position", "id", rows(), {
      id: "d",
      index: 1,
      after: "a",
      before: "b",
    });
    expect(changed.map((row) => [row.id, row.position])).toEqual([["d", 1.5]]);
  });

  test("a move to the top goes one below its new neighbour, to the bottom one above", () => {
    const top = reorderRows("position", "id", rows(), {
      id: "c",
      index: 0,
      after: null,
      before: "a",
    });
    expect(top.map((row) => [row.id, row.position])).toEqual([["c", 0]]);
    const bottom = reorderRows("position", "id", rows(), {
      id: "a",
      index: 4,
      after: "e",
      before: null,
    });
    expect(bottom.map((row) => [row.id, row.position])).toEqual([["a", 6]]);
  });

  test("under a filter the row lands right after its visible neighbour in the whole list", () => {
    const list = rows();
    const changed = reorderRows("position", "id", list, {
      id: "e",
      index: 1,
      after: "a",
      before: "c",
    });
    expect(changed).toHaveLength(1);
    expect(orderOf(apply(list, changed))).toEqual(["a", "e", "b", "c", "d"]);
  });

  test("when the gap runs out the window from the lower rank's floor up two units is spread evenly with the move in place", () => {
    const tied: GridRow[] = [
      { id: "a", position: 1 },
      { id: "b", position: 1 },
      { id: "c", position: 2 },
    ];
    const changed = reorderRows("position", "id", tied, {
      id: "c",
      index: 1,
      after: "a",
      before: "b",
    });
    expect(changed.map((row) => [row.id, row.position])).toEqual([
      ["a", 1.5],
      ["c", 2],
      ["b", 2.5],
    ]);
    expect(orderOf(apply(tied, changed))).toEqual(["a", "c", "b"]);
    const packed: GridRow[] = [
      { id: "a", position: 0.5 },
      { id: "b", position: 1 },
      { id: "c", position: 1 + 1e-14 },
      { id: "d", position: 2.5 },
      { id: "e", position: 3 },
    ];
    const spread = reorderRows("position", "id", packed, {
      id: "e",
      index: 2,
      after: "b",
      before: "c",
    });
    expect(spread.map((row) => [row.id, row.position])).toEqual([
      ["b", 1.4],
      ["e", 1.8],
      ["c", 2.2],
      ["d", 2.6],
    ]);
    expect(orderOf(apply(packed, spread))).toEqual(["a", "b", "e", "c", "d"]);
  });

  test("a spread rank is truncated to twenty places, then rounded to fifteen significant digits", () => {
    expect(formatDecimal(spreadRank(decimalOf(1), 1, 3))).toBe("1.5");
    expect(formatDecimal(spreadRank(decimalOf(4), 1, 6))).toBe(
      "4.28571428571429",
    );
  });

  test("an unknown row or neighbour changes nothing", () => {
    expect(
      reorderRows("position", "id", rows(), {
        id: "z",
        index: 0,
        after: null,
        before: "a",
      }),
    ).toEqual([]);
    expect(
      reorderRows("position", "id", rows(), {
        id: "a",
        index: 0,
        after: "z",
        before: null,
      }),
    ).toEqual([]);
  });

  test("any run of moves leaves the order the moves describe, every value distinct", () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    const move = fc.record({
      id: fc.constantFrom(...ids),
      anchor: fc.constantFrom(...ids),
      after: fc.boolean(),
    });
    fc.assert(
      fc.property(fc.array(move, { maxLength: 80 }), (moves) => {
        let list: GridRow[] = ids.map((id, at) => ({ id, position: at + 1 }));
        let expected = [...ids];
        for (const step of moves) {
          if (step.id === step.anchor) {
            continue;
          }
          list = apply(
            list,
            reorderRows("position", "id", list, {
              id: step.id,
              index: 0,
              after: step.after ? step.anchor : null,
              before: step.after ? null : step.anchor,
            }),
          );
          const rest = expected.filter((id) => id !== step.id);
          const at = rest.indexOf(step.anchor) + (step.after ? 1 : 0);
          expected = [...rest.slice(0, at), step.id, ...rest.slice(at)];
        }
        const values = list.map((row) => Number(row.position));
        return (
          orderOf(list).join() === expected.join() &&
          new Set(values).size === values.length
        );
      }),
    );
  });

  test("rows with no value follow the last one in key order", () => {
    const numbered = numberRows("position", "id", [
      { id: "c", position: null },
      { id: "a", position: 2.5 },
      { id: "b" },
    ]);
    expect(numbered.map((row) => [row.id, row.position])).toEqual([
      ["c", 4],
      ["a", 2.5],
      ["b", 3],
    ]);
  });
});

const SIGNAL = new AbortController().signal;

async function holdRows(source: DataSource, limit: number) {
  const page = await source.fetchPage(MANUAL, limit, SIGNAL);
  return { query: MANUAL, rows: page.rows, nextCursor: page.nextCursor };
}

function countReads(source: DataSource): {
  source: DataSource;
  reads: number[];
} {
  const reads: number[] = [];
  return {
    reads,
    source: {
      ...source,
      fetchPage: (query, limit, signal) => {
        reads.push(limit);
        return source.fetchPage(query, limit, signal);
      },
    },
  };
}

describe("core plans a move and the in-memory source writes it", () => {
  test("the writes carry the ranks read, the next page is in the new order and one row changed", async () => {
    const source = createMemoryDataSource(DEF, rows());
    const writes = await planRowMove(DEF, source, await holdRows(source, 10), {
      id: "e",
      index: 0,
      after: null,
      before: "a",
    });
    expect(writes).toEqual([
      { id: "e", expected: 5, rank: 0 },
      { id: "a", expected: 1, rank: 1 },
    ]);
    const changed = await source.moveRow({
      key: "e",
      after: null,
      before: "a",
      writes,
    });
    expect(changed).toEqual([{ id: "e", position: 0, status: "open" }]);
    const page = await source.fetchPage(MANUAL, 10, SIGNAL);
    expect(page.rows.map((row) => row.id)).toEqual(["e", "a", "b", "c", "d"]);
  });

  test("it sorts by the column on a paged read, and numbers rows that have none", async () => {
    const source = createMemoryDataSource(
      DEF,
      rows().map((row) => ({ ...row, position: null })),
    );
    expect(source.capabilities.sortFields).toContain("position");
    expect(source.capabilities.thenByFields).not.toContain("position");
    const first = await source.fetchPage(MANUAL, 2, SIGNAL);
    expect(first.rows.map((row) => row.position)).toEqual([1, 2]);
    await source.moveRow({
      key: "e",
      after: "a",
      before: "b",
      writes: await planRowMove(DEF, source, await holdRows(source, 10), {
        id: "e",
        index: 1,
        after: "a",
        before: "b",
      }),
    });
    const page = await source.fetchPage(MANUAL, 10, SIGNAL);
    expect(page.rows.map((row) => row.id)).toEqual(["a", "e", "b", "c", "d"]);
  });

  test("a move below the last row held reads the next rows once to find its neighbour", async () => {
    const counted = countReads(createMemoryDataSource(DEF, rows()));
    const held = await holdRows(counted.source, 2);
    counted.reads.length = 0;
    const writes = await planRowMove(DEF, counted.source, held, {
      id: "a",
      index: 1,
      after: "b",
      before: null,
    });
    expect(counted.reads).toEqual([PAGE_LIMIT_MAX]);
    expect(writes).toEqual([
      { id: "a", expected: 1, rank: 2.5 },
      { id: "b", expected: 2, rank: 2 },
      { id: "c", expected: 3, rank: 3 },
    ]);
  });

  test("a move between rows held reads nothing more", async () => {
    const counted = countReads(createMemoryDataSource(DEF, rows()));
    const held = await holdRows(counted.source, 3);
    counted.reads.length = 0;
    await planRowMove(DEF, counted.source, held, {
      id: "c",
      index: 1,
      after: "a",
      before: "b",
    });
    expect(counted.reads).toEqual([]);
  });

  test("a spread whose window reaches past one more read is refused as move_window_too_large", async () => {
    const tied = Array.from({ length: PAGE_LIMIT_MAX + 3 }, (_, at) => ({
      id: String(at).padStart(5, "0"),
      position: 1,
    }));
    const source = createMemoryDataSource(DEF, tied);
    await expect(
      planRowMove(DEF, source, await holdRows(source, 2), {
        id: "00000",
        index: 1,
        after: "00001",
        before: null,
      }),
    ).rejects.toMatchObject({
      code: "move_window_too_large",
      params: { limit: PAGE_LIMIT_MAX },
    });
  });

  test("a spread that would write more rows than one write list holds is refused as move_window_too_large", async () => {
    const tied = Array.from({ length: MOVE_WRITES_MAX + 20 }, (_, at) => ({
      id: String(at).padStart(5, "0"),
      position: 1,
    }));
    const source = createMemoryDataSource(DEF, tied);
    await expect(
      planRowMove(DEF, source, await holdRows(source, PAGE_LIMIT_MAX), {
        id: "00000",
        index: 1,
        after: "00001",
        before: null,
      }),
    ).rejects.toMatchObject({
      code: "move_window_too_large",
      params: { limit: MOVE_WRITES_MAX },
    });
  });

  test("a move anchored on itself is an invalid id, and a def with no column cannot plan one", async () => {
    const source = createMemoryDataSource(DEF, rows());
    const held = await holdRows(source, 10);
    await expect(
      planRowMove(DEF, source, held, {
        id: "a",
        index: 0,
        after: "a",
        before: null,
      }),
    ).rejects.toMatchObject({ code: "invalid_value", params: { field: "id" } });
    await expect(
      planRowMove(TEST_DEF, source, held, {
        id: "1",
        index: 0,
        after: "2",
        before: null,
      }),
    ).rejects.toMatchObject({ code: "unsupported" });
  });

  test("a stale expected rank is refused as move_conflict and writes nothing", async () => {
    const source = createMemoryDataSource(DEF, rows());
    await expect(
      source.moveRow({
        key: "e",
        after: null,
        before: "a",
        writes: [
          { id: "e", expected: 5, rank: 0.5 },
          { id: "a", expected: 1.5, rank: 1 },
        ],
      }),
    ).rejects.toMatchObject({ code: "move_conflict" });
    const page = await source.fetchPage(MANUAL, 10, SIGNAL);
    expect(page.rows.map((row) => [row.id, row.position])).toEqual([
      ["a", 1],
      ["b", 2],
      ["c", 3],
      ["d", 4],
      ["e", 5],
    ]);
  });

  test("an unknown moved row is refused as unknown_row", async () => {
    const source = createMemoryDataSource(DEF, rows());
    await expect(
      source.moveRow({
        key: "nope",
        after: null,
        before: null,
        writes: [{ id: "nope", expected: 1, rank: 2 }],
      }),
    ).rejects.toMatchObject({ code: "unknown_row", params: { id: "nope" } });
  });

  test("every move core plans, over any ranks with ties, unranked rows and a page cut, is one planned move every source takes", async () => {
    const ids = ["a", "b", "c", "d", "e", "f", "g"];
    const rank = fc.option(
      fc.integer({ min: 0, max: 24 }).map((quarter) => quarter / 4),
      { nil: null },
    );
    const move = fc.record({
      ranks: fc.array(rank, { minLength: ids.length, maxLength: ids.length }),
      id: fc.constantFrom(...ids),
      anchor: fc.constantFrom(...ids),
      after: fc.boolean(),
      held: fc.integer({ min: 2, max: ids.length }),
    });
    await fc.assert(
      fc.asyncProperty(move, async (step) => {
        fc.pre(step.id !== step.anchor);
        const source = createMemoryDataSource(
          DEF,
          ids.map((id, at) => ({ id, position: step.ranks[at] })),
        );
        const writes = await planRowMove(
          DEF,
          source,
          await holdRows(source, step.held),
          {
            id: step.id,
            index: 0,
            after: step.after ? step.anchor : null,
            before: step.after ? null : step.anchor,
          },
        ).catch(() => null);
        fc.pre(writes !== null);
        expect(isPlannedMove(writes)).toBe(true);
        await source.moveRow({
          key: step.id,
          after: step.after ? step.anchor : null,
          before: step.after ? null : step.anchor,
          writes,
        });
      }),
    );
  });
});

describe("numbering a large list on load", () => {
  test("half a million rows are numbered without running out of stack", () => {
    const list: GridRow[] = Array.from({ length: 500_000 }, (_, at) => ({
      id: String(at).padStart(7, "0"),
      position: at % 2 === 0 ? at : null,
    }));
    const numbered = numberRows("position", "id", list);
    expect(numbered[1].position).toBe(499_999);
  });
});
