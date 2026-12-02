import { afterEach, describe, expect, test } from "bun:test";

import { mapSourceQueries } from "./data-source.ts";
import { sameCellValue, type CellEdit } from "./edits.ts";
import { createTestSource, settle } from "./grid-def.fixture.ts";
import type { GridRow } from "./grid-def.ts";
import { createHttpSource } from "./http-source.ts";
import { DEFAULT_LIMITS, resolveLimits } from "./limits.ts";
import { createRowStore } from "./row-store.ts";
import { createMemorySource } from "./memory-source.ts";
import { SourceError } from "./problems.ts";
import { defaultQuery } from "./query-actions.ts";
import { createQueryStore, type GuardedChange } from "./query-store.ts";
import type { QueryState } from "./query-state.ts";
import { withScope } from "./scope.ts";
import { EDIT_DEF, editField } from "./edit.fixture.ts";

const signal = new AbortController().signal;
const BASE = defaultQuery(EDIT_DEF);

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
  return createMemorySource(EDIT_DEF, [row("a", "Alpha"), row("b", "Beta")], {
    editable,
  });
}

function edit(id: string, field: string, value: unknown, expected: unknown) {
  return { id, field, value, expected } as CellEdit;
}

async function titles(source: ReturnType<typeof createSource>) {
  const page = await source.fetchPage(BASE, 10, signal);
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

describe("limits", () => {
  test("editLimit is 500 by default and can be overridden", () => {
    expect(DEFAULT_LIMITS.editLimit).toBe(500);
    expect(resolveLimits({ editLimit: 20 }).editLimit).toBe(20);
    expect(() => resolveLimits({ editLimit: 0 })).toThrow();
  });
});

describe("editing the memory source", () => {
  test("it declares its editable fields with its limits, never the key or the order field", async () => {
    const limits = await createSource([
      "title",
      "id",
      "position",
      "nope",
    ]).fetchLimits(signal);
    expect(limits?.editable).toEqual(["title"]);
    expect(limits?.editLimit).toBe(500);
    expect(
      await createMemorySource(EDIT_DEF, []).fetchLimits(signal),
    ).toBeNull();
  });

  test("its export limit is every row it holds, since it caps no export", async () => {
    const many = Array.from({ length: 60_000 }, (_, at) =>
      row(`r${at}`, `Row ${at}`),
    );
    const limits = await createMemorySource(EDIT_DEF, many, {
      editable: ["title"],
    }).fetchLimits(signal);
    expect(limits?.exportLimit).toBe(60_000);
  });

  test("a save writes every edit", async () => {
    const source = createSource();
    const result = await source.saveEdits([
      edit("a", "title", "Hello", "Alpha"),
      edit("a", "note", "World", null),
      edit("b", "title", "Bye", "Beta"),
    ]);
    expect(result).toEqual({ saved: true });
    const page = await source.fetchPage(BASE, 10, signal);
    expect(page.rows[1]).toMatchObject({ title: "Hello", note: "World" });
    expect(await titles(source)).toEqual(["Bye", "Hello"]);
  });

  test("one failure writes nothing and every failed cell is named with its code", async () => {
    const source = createSource();
    await source.saveEdits([edit("b", "title", "Changed", "Beta")]);
    const result = await source.saveEdits([
      edit("a", "title", "Fine", "Alpha"),
      edit("b", "title", "Mine", "Beta"),
      edit("a", "budget", 5, 100),
      edit("a", "points", 1.5, 1),
      edit("zz", "title", "Ghost", "x"),
    ]);
    expect(result).toEqual({
      saved: false,
      failures: [
        {
          id: "b",
          field: "title",
          code: "conflict",
          params: { field: "title" },
          current: "Changed",
        },
        {
          id: "a",
          field: "budget",
          code: "not_editable",
          params: { field: "budget" },
        },
        {
          id: "a",
          field: "points",
          code: "wrong_type",
          params: { field: "points" },
        },
        {
          id: "zz",
          field: "title",
          code: "unknown_row",
          params: { field: "title" },
        },
      ],
    });
    expect(await titles(source)).toEqual(["Alpha", "Changed"]);
  });

  test("more edits than editLimit are refused whole", async () => {
    const source = createMemorySource(EDIT_DEF, [row("a", "Alpha")], {
      editable: ["title"],
      editLimit: 1,
    });
    const over = source.saveEdits([
      edit("a", "title", "One", "Alpha"),
      edit("a", "note", "Two", null),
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
      filters: [{ field: "status", op: "any_of", values: ["open"] }],
    };
    expect(source.matchesRow(query, row("a", "Alpha"))).toBe(true);
    expect(source.matchesRow(query, row("a", "Alpha", "done"))).toBe(false);
    expect(
      source.matchesRow({ ...BASE, search: "alp" }, row("a", "Alpha")),
    ).toBe(true);
    expect(source.matchesRow({ ...BASE, search: "alp" }, row("a", "Zed"))).toBe(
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
        return { saved: true };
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
    const edits = [edit("a", "title", "x", "y")];
    await mapped.saveEdits(edits);
    mapped.matchesRow(BASE, row("a", "Alpha"));
    expect(saved).toEqual([edits]);
    expect(seen.map((query) => query.cursor)).toEqual(["fetch"]);
  });

  test("a scope's filters count when a row is matched", () => {
    const scoped = withScope(createSource(), {
      filters: [{ field: "status", op: "any_of", values: ["done"] }],
    });
    expect(scoped.matchesRow(BASE, row("a", "Alpha"))).toBe(false);
    expect(scoped.matchesRow(BASE, row("a", "Alpha", "done"))).toBe(true);
  });
});

describe("the HTTP source", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  test("saveEdits posts every edit to the edit route in one request", async () => {
    const calls: [string, RequestInit][] = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return Response.json({ saved: true });
    }) as unknown as typeof fetch;
    const source = createHttpSource({ ...EDIT_DEF, indexes: [] }, "/api/edits");
    const edits = [edit("a", "title", "x", "y"), edit("b", "title", "z", "y")];
    expect(await source.saveEdits(edits)).toEqual({ saved: true });
    expect(calls).toHaveLength(1);
    expect(calls[0][0]).toBe("/api/edits/edit");
    expect(calls[0][1].method).toBe("POST");
    expect(JSON.parse(String(calls[0][1].body))).toEqual({ edits });
  });

  test("a refused request surfaces its code", async () => {
    globalThis.fetch = (async () =>
      Response.json(
        { error: "too_many_edits", code: "too_many_edits", params: { max: 2 } },
        { status: 400 },
      )) as unknown as typeof fetch;
    const source = createHttpSource({ ...EDIT_DEF, indexes: [] }, "/api/edits");
    const failed = source.saveEdits([]);
    expect(failed).rejects.toBeInstanceOf(SourceError);
    expect(failed).rejects.toMatchObject({ code: "too_many_edits" });
  });
});

describe("edit mode on the query store", () => {
  function createStore(view: "grid" | "list" = "grid", edit = false) {
    return createQueryStore(
      EDIT_DEF,
      createSource().capabilities,
      BASE,
      view,
      edit,
    );
  }

  test("edit mode turns on and off, and only the grid view holds it", () => {
    const store = createStore();
    expect(store.getEdit()).toBe(false);
    store.setEdit(true);
    expect(store.getEdit()).toBe(true);
    expect(store.getHistoryWrite()).toBe("push");
    store.setView("list");
    expect(store.getEdit()).toBe(false);
    store.setEdit(true);
    expect(store.getEdit()).toBe(false);
    expect(createStore("list", true).getEdit()).toBe(false);
    expect(createStore("grid", true).getEdit()).toBe(true);
  });

  test("a grouped query never holds edit mode", () => {
    const def = { ...EDIT_DEF, aggregateBy: ["status"] };
    const store = createQueryStore(
      def,
      createMemorySource(def, []).capabilities,
      defaultQuery(def),
      "grid",
      true,
    );
    expect(store.getEdit()).toBe(true);
    store.replace({ ...store.getQuery(), group: ["status"] });
    expect(store.getQuery().group).toEqual(["status"]);
    expect(store.getEdit()).toBe(false);
    const grouped = createQueryStore(
      def,
      createMemorySource(def, []).capabilities,
      { ...defaultQuery(def), group: ["status"] },
      "grid",
      true,
    );
    expect(grouped.getQuery().group).toEqual(["status"]);
    expect(grouped.getEdit()).toBe(false);
  });

  test("a repeated cell is refused by the memory source", () => {
    const repeated = createSource().saveEdits([
      edit("a", "title", "One", "Alpha"),
      edit("a", "title", "Two", "Alpha"),
    ]);
    expect(repeated).rejects.toMatchObject({ code: "invalid_value" });
  });

  test("a guard holds a change until it is applied or cancelled", () => {
    const store = createStore("grid", true);
    const held: GuardedChange[] = [];
    store.setGuard((change) => {
      held.push(change);
      return false;
    });
    store.replace({ ...BASE, search: "abc" });
    expect(store.getQuery().search).toBeNull();
    expect(held).toHaveLength(1);
    held[0].apply();
    expect(store.getQuery().search).toBe("abc");
    store.setEdit(false);
    expect(store.getEdit()).toBe(true);
    store.replace(store.getQuery());
    expect(held).toHaveLength(2);
    let heard = 0;
    store.subscribe(() => {
      heard += 1;
    });
    held[1].cancel();
    expect(heard).toBe(1);
    expect(store.getEdit()).toBe(true);
    expect(store.getHistoryWrite()).toBe("push");
    store.setGuard(null);
    store.setEdit(false);
    expect(store.getEdit()).toBe(false);
  });
});

describe("refreshing the rows", () => {
  test("the loaded rows stay until the first page arrives again", async () => {
    const source = createSource();
    const query = createQueryStore(EDIT_DEF, source.capabilities, BASE);
    const rows = createRowStore(query, source, 10);
    const stop = rows.subscribe(() => undefined);
    await settle();
    expect(rows.getState().rows).toHaveLength(2);
    await source.saveEdits([edit("a", "title", "Zeta", "Alpha")]);
    rows.refresh();
    expect(rows.getState().rows).toHaveLength(2);
    expect(rows.getState().status).toBe("loading");
    await settle();
    expect(rows.getState().status).toBe("idle");
    expect(rows.getState().rows.map((item) => item.title)).toEqual([
      "Beta",
      "Zeta",
    ]);
    stop();
  });

  test("every loaded page is fetched again, so a deep scroll keeps its rows", async () => {
    const source = createMemorySource(
      EDIT_DEF,
      Array.from({ length: 7 }, (_, at) => row(`r${at}`, `Row ${at}`)),
      { editable: ["title"] },
    );
    const query = createQueryStore(EDIT_DEF, source.capabilities, BASE);
    const rows = createRowStore(query, source, 2);
    const stop = rows.subscribe(() => undefined);
    await settle();
    rows.loadMore();
    await settle();
    rows.loadMore();
    await settle();
    expect(rows.getState().rows).toHaveLength(6);
    await source.saveEdits([edit("r5", "title", "Row 5b", "Row 5")]);
    rows.refresh();
    await settle();
    expect(rows.getState()).toMatchObject({ status: "idle", pages: 3 });
    expect(rows.getState().rows).toHaveLength(6);
    expect(rows.getState().rows.map((item) => item.title)).toContain("Row 5b");
    rows.loadMore();
    await settle();
    expect(rows.getState().rows).toHaveLength(7);
    stop();
  });
});
