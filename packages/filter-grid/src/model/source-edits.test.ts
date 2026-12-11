import { describe, expect, test } from "bun:test";

import { mapSourceQueries } from "./source-queries.ts";
import {
  listGridEditableFields,
  sameCellValue,
  type CellEdit,
} from "./edits.ts";
import { createTestSource, settle } from "./grid-def.fixture.ts";
import type { GridRow } from "./grid-def.ts";
import { createRowStore } from "./row-store.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";
import { defaultQuery } from "./query-actions.ts";
import { createQueryStore, resolveEditAvailability } from "./query-store.ts";
import type { QueryState } from "./query-state.ts";
import { withScope } from "./scope.ts";
import { EDIT_DEF, editField } from "./edit.fixture.ts";

const signal = new AbortController().signal;
const BASE = defaultQuery(EDIT_DEF);
const A = "018f4b5e-0000-7000-8000-00000000000a";
const B = "018f4b5e-0000-7000-8000-00000000000b";
const GHOST = "018f4b5e-0000-7000-8000-0000000000ff";

function row(id: string, title: string, status = "open"): GridRow {
  return {
    id,
    title,
    note: null,
    points: 1,
    ratio: null,
    budget: 100,
    done: false,
    status,
    tags: [],
    due: null,
    seen_at: null,
  };
}

function createSource(editable = ["title", "note", "status", "points"]) {
  return createMemoryDataSource(EDIT_DEF, [row(A, "Alpha"), row(B, "Beta")], {
    editable,
  });
}

function edit(id: string, field: string, value: unknown, expected: unknown) {
  return { id, field, value, expected } as CellEdit;
}

async function titles(source: ReturnType<typeof createSource>) {
  const page = await source.listRows(BASE, 10, signal);
  return page.rows.map((item) => item.title);
}

describe("sameCellValue", () => {
  test("empty matches null only on a nullable text, as the save statement compares", () => {
    expect(sameCellValue(editField("note"), "", null)).toBe(true);
    expect(sameCellValue(editField("title"), "", null)).toBe(false);
    expect(sameCellValue(editField("tags"), [], null)).toBe(false);
    expect(sameCellValue(editField("tags"), [], [])).toBe(true);
    expect(sameCellValue(editField("points"), 1, undefined)).toBe(false);
    expect(sameCellValue(editField("points"), null, undefined)).toBe(true);
    expect(
      sameCellValue(
        editField("seen_at"),
        "2026-03-04T10:30:20Z",
        "2026-03-04T10:30:00.000Z",
      ),
    ).toBe(true);
  });
});

describe("editing the memory source", () => {
  test("a save writes every edit", async () => {
    const source = createSource();
    const result = await source.saveEdits([
      edit(A, "title", "Hello", "Alpha"),
      edit(A, "note", "World", null),
      edit(B, "title", "Bye", "Beta"),
    ]);
    expect(result.saved).toBe(true);
    const page = await source.listRows(BASE, 10, signal);
    expect(page.rows[1]).toMatchObject({ title: "Hello", note: "World" });
    expect(await titles(source)).toEqual(["Bye", "Hello"]);
  });

  test("one failure writes nothing and every failed cell is named with its code", async () => {
    const source = createSource();
    await source.saveEdits([edit(B, "title", "Changed", "Beta")]);
    const result = await source.saveEdits([
      edit(A, "title", "Fine", "Alpha"),
      edit(B, "title", "Mine", "Beta"),
      edit(A, "budget", 5, 100),
      edit(A, "points", 1.5, 1),
      edit(GHOST, "title", "Ghost", "x"),
    ]);
    expect(result).toEqual({
      saved: false,
      failures: [
        {
          id: B,
          field: "title",
          code: "conflict",
          params: { field: "title" },
          current: "Changed",
        },
        {
          id: A,
          field: "budget",
          code: "not_editable",
          params: { field: "budget" },
        },
        {
          id: A,
          field: "points",
          code: "wrong_type",
          params: { field: "points" },
        },
        {
          id: GHOST,
          field: "title",
          code: "unknown_row",
          params: { field: "title" },
        },
      ],
    });
    expect(await titles(source)).toEqual(["Alpha", "Changed"]);
  });

  test("more edits than editLimit are refused whole", async () => {
    const source = createMemoryDataSource(EDIT_DEF, [row(A, "Alpha")], {
      editable: ["title"],
      editLimit: 1,
    });
    const over = source.saveEdits([
      edit(A, "title", "One", "Alpha"),
      edit(A, "note", "Two", null),
    ]);
    expect(over).rejects.toMatchObject({
      code: "too_many_edits",
      params: { max: 1 },
    });
  });

  test("matchesRow tests a row against the filters and the search", () => {
    const source = createSource();
    const query: QueryState = {
      ...BASE,
      filters: [{ field: "status", op: "in", values: ["open"] }],
    };
    expect(source.matchesRow(query, row(A, "Alpha"))).toBe(true);
    expect(source.matchesRow(query, row(A, "Alpha", "done"))).toBe(false);
    expect(source.matchesRow({ ...BASE, search: "alp" }, row(A, "Alpha"))).toBe(
      true,
    );
    expect(source.matchesRow({ ...BASE, search: "alp" }, row(A, "Zed"))).toBe(
      false,
    );
  });
});

describe("wrappers", () => {
  test("saveEdits passes through and matchesRow sees the mapped query", async () => {
    const seen: QueryState[] = [];
    const saved: CellEdit[][] = [];
    const source = createTestSource(createSource().capabilities, {
      saveEdits: async (edits) => {
        saved.push(edits);
        return { saved: true, rows: [] };
      },
      matchesRow: (query) => {
        seen.push(query);
        return true;
      },
    });
    const mapped = mapSourceQueries(source, {
      fetch: (query) => ({ ...query, cursor: "fetch" }),
      check: (query) => ({ ...query, cursor: "check" }),
    });
    const edits = [edit(A, "title", "x", "y")];
    await mapped.saveEdits(edits);
    mapped.matchesRow(BASE, row(A, "Alpha"));
    expect(saved).toEqual([edits]);
    expect(seen.map((query) => query.cursor)).toEqual(["fetch"]);
  });

  test("a scope's filters count when a row is matched", () => {
    const scoped = withScope(createSource(), {
      filters: [{ field: "status", op: "in", values: ["done"] }],
    });
    expect(scoped.matchesRow(BASE, row(A, "Alpha"))).toBe(false);
    expect(scoped.matchesRow(BASE, row(A, "Alpha", "done"))).toBe(true);
  });
});

describe("edit mode on the query store", () => {
  function createStore(layout: "table" | "list" = "table", edit = false) {
    return createQueryStore(
      EDIT_DEF,
      createSource().capabilities,
      BASE,
      layout,
      edit,
    );
  }

  test("edit mode turns on and off, and only the table view type holds it", () => {
    const store = createStore();
    expect(store.getEdit()).toBe(false);
    store.setEdit(true);
    expect(store.getEdit()).toBe(true);
    expect(store.getHistoryWrite()).toBe("push");
    store.setEdit(false);
    store.setViewType("list");
    store.setEdit(true);
    expect(store.getEdit()).toBe(false);
    expect(createStore("list", true).getEdit()).toBe(false);
    expect(createStore("table", true).getEdit()).toBe(true);
  });

  test("a grouped query never holds edit mode", () => {
    const def = { ...EDIT_DEF, aggregateBy: ["status"] };
    const store = createQueryStore(
      def,
      createMemoryDataSource(def, []).capabilities,
      defaultQuery(def),
      "table",
      true,
    );
    expect(store.getEdit()).toBe(true);
    store.replace({ ...store.getQuery(), group: ["status"] });
    expect(store.getQuery().group).toEqual(["status"]);
    expect(store.getEdit()).toBe(false);
    const grouped = createQueryStore(
      def,
      createMemoryDataSource(def, []).capabilities,
      { ...defaultQuery(def), group: ["status"] },
      "table",
      true,
    );
    expect(grouped.getQuery().group).toEqual(["status"]);
    expect(grouped.getEdit()).toBe(false);
  });

  test("a grid with no editable fields never holds edit mode, so ?edit leaves the query unlocked", () => {
    const store = createQueryStore(
      EDIT_DEF,
      createSource().capabilities,
      BASE,
      "table",
      true,
      undefined,
      false,
    );
    expect(store.getEdit()).toBe(false);
    store.setEdit(true);
    expect(store.getEdit()).toBe(false);
    store.dispatch({ type: "setSearch", value: "abc" });
    expect(store.getQuery().search).toBe("abc");
    store.replace(store.getQuery(), "table", "push", true);
    expect(store.getEdit()).toBe(false);
  });

  test("edit availability: no fields or another layout is unavailable, a grouped table is grouped", () => {
    expect(
      resolveEditAvailability({ query: BASE, viewType: "table" }, true),
    ).toBe("available");
    expect(
      resolveEditAvailability({ query: BASE, viewType: "table" }, false),
    ).toBe("unavailable");
    expect(
      resolveEditAvailability({ query: BASE, viewType: "board" }, true),
    ).toBe("unavailable");
    expect(
      resolveEditAvailability(
        { query: { ...BASE, group: ["status"] }, viewType: "table" },
        true,
      ),
    ).toBe("grouped");
  });

  test("the editable fields need a save function", () => {
    expect(
      listGridEditableFields(EDIT_DEF, ["title"], { saveEdits: true }),
    ).toEqual(["title"]);
    expect(
      listGridEditableFields(EDIT_DEF, ["title"], { saveEdits: false }),
    ).toEqual([]);
  });

  test("a repeated cell is refused by the memory source", () => {
    const repeated = createSource().saveEdits([
      edit(A, "title", "One", "Alpha"),
      edit(A, "title", "Two", "Alpha"),
    ]);
    expect(repeated).rejects.toMatchObject({ code: "invalid_value" });
  });

  test("edit mode locks the query and the layout, while a navigation still lands", () => {
    const store = createStore("table", true);
    let heard = 0;
    store.subscribe(() => {
      heard += 1;
    });
    store.dispatch({ type: "setSearch", value: "abc" });
    store.setViewType("list");
    expect(heard).toBe(0);
    expect(store.getQuery().search).toBeNull();
    expect(store.getViewType()).toBe("table");
    store.replace({ ...BASE, search: "abc" }, "table", "replace", false);
    expect(store.getQuery().search).toBe("abc");
    expect(store.getEdit()).toBe(false);
  });
});

describe("patching the saved rows", () => {
  test("a save returns the rows it wrote, which patch in place in one emit and leave once they stop matching", async () => {
    const source = createMemoryDataSource(
      EDIT_DEF,
      Array.from({ length: 7 }, (_, at) =>
        row(`00000000-0000-7000-8000-00000000000${at}`, `Row ${at}`),
      ),
      { editable: ["title", "status"] },
    );
    const open: QueryState = {
      ...BASE,
      filters: [{ field: "status", op: "in", values: ["open"] }],
    };
    const query = createQueryStore(EDIT_DEF, source.capabilities, open);
    const rows = createRowStore(query, source, 2);
    const stop = rows.subscribe(() => undefined);
    await settle();
    rows.loadMore();
    await settle();
    rows.loadMore();
    await settle();
    expect(rows.getState().rows).toHaveLength(6);
    const result = await source.saveEdits([
      edit("00000000-0000-7000-8000-000000000005", "title", "Row 5b", "Row 5"),
      edit("00000000-0000-7000-8000-000000000001", "status", "done", "open"),
    ]);
    expect(result.saved).toBe(true);
    const written = result.saved ? result.rows : [];
    expect(written.map((item) => [item.id, item.title, item.status])).toEqual([
      ["00000000-0000-7000-8000-000000000005", "Row 5b", "open"],
      ["00000000-0000-7000-8000-000000000001", "Row 1", "done"],
    ]);
    let emits = 0;
    const heard = rows.watch(() => {
      emits += 1;
    });
    rows.patchRows(
      new Map(written.map((item) => [String(item.id), item])),
      (item) => source.matchesRow(open, item),
    );
    heard();
    expect(emits).toBe(1);
    expect(rows.getState()).toMatchObject({ status: "idle", pages: 3 });
    expect(rows.getState().rows.map((item) => item.id)).not.toContain(
      "00000000-0000-7000-8000-000000000001",
    );
    expect(rows.getState().rows).toHaveLength(5);
    expect(rows.getState().rows.map((item) => item.title)).toContain("Row 5b");
    stop();
  });
});
