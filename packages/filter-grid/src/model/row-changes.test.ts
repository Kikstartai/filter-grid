import { describe, expect, test } from "bun:test";

import { createBoardStore, getLaneQueries, type BoardStore } from "./board.ts";
import { createGridSource, type GridFunctions } from "./data-source.ts";
import type { BaseGridDef, GridRow } from "./grid-def.ts";
import { settle } from "./grid-def.fixture.ts";
import { createGroupStore, type GroupStore } from "./groups.ts";
import { createMemorySource, type MemoryFunctions } from "./memory-source.ts";
import { defaultQuery } from "./query-actions.ts";
import { createQueryStore } from "./query-store.ts";
import { createRowChangeActions } from "./row-changes.ts";
import { createRowStore } from "./row-store.ts";
import { createSelectionStore, type SelectionStore } from "./selection.ts";
import { createStore } from "./store.ts";
import { createSummaryStores } from "./summary-stores.ts";

const DEF: BaseGridDef = {
  id: "changes",
  defaultSort: [{ field: "name", direction: "asc" }],
  laneField: "status",
  totalFields: ["points"],
  filters: ["status"],
  sorts: ["name"],
  groups: ["status"],
  fields: [
    { key: "id", label: "ID", type: "text", hidden: true },
    { key: "name", label: "Name", type: "text" },
    {
      key: "status",
      label: "Status",
      type: "enum",
      options: [
        { value: "open", label: "Open" },
        { value: "done", label: "Done" },
      ],
    },
    { key: "points", label: "Points", type: "integer" },
  ],
};

const OPEN = {
  type: "setFilter" as const,
  filter: { field: "status", op: "in" as const, values: ["open"] },
};

function listRows(): GridRow[] {
  return ["a", "b", "c", "d"].map((name, at) => ({
    id: name,
    name,
    status: at % 2 === 0 ? "open" : "done",
    points: at + 1,
  }));
}

type Recorded = "rows" | "summaries" | "groups" | "lanes";

type Calls = Record<Recorded, number>;

function listNoCalls(): Calls {
  return { rows: 0, summaries: 0, groups: 0, lanes: 0 };
}

function record(memory: MemoryFunctions, calls: Calls): GridFunctions {
  return {
    ...memory,
    getRows: async (request, signal) => {
      if (request.group.length > 0) {
        calls.groups += 1;
      } else if (request.limit === 0) {
        calls.summaries += 1;
      } else {
        calls.rows += 1;
      }
      return memory.getRows(request, signal);
    },
    getLanes: async (request, signal) => {
      calls.lanes += 1;
      return memory.getLanes(request, signal);
    },
  };
}

function never(): void {
  return;
}

async function flush(): Promise<void> {
  for (let turn = 0; turn < 6; turn += 1) {
    await settle();
  }
}

function pick(selection: SelectionStore, ...ids: string[]): void {
  ids.forEach((id) => selection.press(id, [], false));
}

type Reader = "rows" | "groups" | "board";

async function mount(holdsAllRows: boolean, reader: Reader = "rows") {
  const memory = createMemorySource(DEF, listRows());
  const calls = listNoCalls();
  const source = createGridSource(DEF, record(memory, calls), {
    holdsAllRows,
  });
  const query = createQueryStore(
    DEF,
    source.capabilities,
    defaultQuery(DEF),
    "table",
  );
  const rows = createRowStore(query, source, 50);
  const stores = {
    query,
    rows,
    ...createSummaryStores(query, source, holdsAllRows ? null : rows),
    selection: createSelectionStore(),
    board: createStore<BoardStore | null>(null),
    groups: createStore<GroupStore | null>(null),
  };
  if (reader === "rows") {
    rows.subscribe(never);
  }
  if (reader === "groups") {
    const groups = createGroupStore(DEF, source, {
      ...defaultQuery(DEF),
      group: ["status"],
    });
    groups.subscribe(never);
    stores.groups.set(groups);
  }
  if (reader === "board") {
    const lanes = getLaneQueries(DEF, defaultQuery(DEF), source);
    const board = createBoardStore(DEF, source, lanes ?? new Map(), []);
    board.subscribe(never);
    stores.board.set(board);
  }
  stores.count.subscribe(never);
  stores.total.subscribe(never);
  await flush();
  Object.assign(calls, listNoCalls());
  const actions = createRowChangeActions(DEF, source, stores);
  return { memory, calls, actions, stores };
}

const names = (rows: GridRow[]) => rows.map((row) => row.name);

const SUMMARIES_ONLY: Calls = { ...listNoCalls(), summaries: 1 };

for (const [path, holdsAllRows] of [
  ["the memory source", true],
  ["a recording server source", false],
] as const) {
  describe(`outside row changes over ${path}`, () => {
    const refreshed: Calls = holdsAllRows
      ? { ...SUMMARIES_ONLY, rows: 1 }
      : { ...listNoCalls(), rows: 1 };

    test("refresh reads the first page and the summaries again, in one request on a server and once each in memory, and shows a row created elsewhere", async () => {
      const { memory, calls, actions, stores } = await mount(holdsAllRows);
      await memory.writeRows([
        { id: "e", name: "e", status: "open", points: 5 },
      ]);
      actions.refresh();
      await flush();
      expect(names(stores.rows.getState().rows)).toEqual([
        "a",
        "b",
        "c",
        "d",
        "e",
      ]);
      expect(stores.count.getState().result).toBe(5);
      expect(calls).toEqual(refreshed);
    });

    test("refresh clears a selection holding a row it no longer reads, and keeps one it does and everything matching", async () => {
      const { memory, actions, stores } = await mount(holdsAllRows);
      pick(stores.selection, "a", "b");
      actions.refresh();
      await flush();
      expect(stores.selection.get().ids).toEqual(["a", "b"]);
      await memory.deleteRows(["b"]);
      actions.refresh();
      await flush();
      expect(stores.selection.get().ids).toEqual([]);
      stores.selection.selectMatching();
      actions.refresh();
      await flush();
      expect(stores.selection.get().allMatching).toBe(true);
    });

    test("a patch clears nothing over a row another view selected and these rows never held", async () => {
      const { actions, stores } = await mount(holdsAllRows);
      pick(stores.selection, "elsewhere");
      actions.patchRows([]);
      await flush();
      expect(stores.selection.get().ids).toEqual(["elsewhere"]);
      actions.refresh();
      await flush();
      expect(stores.selection.get().ids).toEqual(["elsewhere"]);
    });

    test("a row another view selected is cleared when it is removed during Edit mode", async () => {
      const { actions, stores } = await mount(holdsAllRows);
      pick(stores.selection, "elsewhere");
      stores.query.setEdit(true);
      actions.removeRows(["elsewhere"]);
      expect(stores.selection.get().ids).toEqual([]);
    });

    test("a patch that takes a selected row out of the query clears it in every view", async () => {
      for (const reader of ["rows", "groups", "board"] as const) {
        const { actions, stores } = await mount(holdsAllRows, reader);
        stores.query.dispatch(OPEN);
        await flush();
        pick(stores.selection, "a");
        const row = { id: "a", name: "a", status: "open", points: 1 };
        actions.patchRows([row]);
        await flush();
        expect(stores.selection.get().ids).toEqual(["a"]);
        actions.patchRows([{ ...row, status: "done" }]);
        await flush();
        expect(stores.selection.get().ids).toEqual([]);
      }
    });

    test("a patch that takes a row these never held out of the query clears it", async () => {
      const { actions, stores } = await mount(holdsAllRows);
      stores.query.dispatch(OPEN);
      await flush();
      pick(stores.selection, "elsewhere");
      const row = { id: "elsewhere", name: "z", status: "open", points: 1 };
      actions.patchRows([row]);
      expect(stores.selection.get().ids).toEqual(["elsewhere"]);
      actions.patchRows([{ ...row, status: "done" }]);
      expect(stores.selection.get().ids).toEqual([]);
    });

    test("while everything matching is selected, removing a held row clears the selection and one never read does not", async () => {
      const { actions, stores } = await mount(holdsAllRows);
      stores.selection.selectMatching();
      actions.removeRows(["elsewhere"]);
      await flush();
      expect(stores.selection.get().allMatching).toBe(true);
      actions.removeRows(["b"]);
      await flush();
      expect(stores.selection.get().allMatching).toBe(false);
    });

    test("removeRows clears a selection holding a removed row in every view", async () => {
      for (const reader of ["rows", "groups", "board"] as const) {
        const { actions, stores } = await mount(holdsAllRows, reader);
        pick(stores.selection, "a", "b");
        actions.removeRows(["c"]);
        await flush();
        expect(stores.selection.get().ids).toEqual(["a", "b"]);
        actions.removeRows(["b"]);
        await flush();
        expect(stores.selection.get().ids).toEqual([]);
      }
    });

    test("patchRows replaces the held rows in place by key and reads only the summaries", async () => {
      const { memory, calls, actions, stores } = await mount(holdsAllRows);
      const saved = await memory.writeRows([
        { id: "b", name: "b", status: "done", points: 20 },
        { id: "c", name: "c", status: "open", points: 30 },
      ]);
      actions.patchRows(saved);
      expect(
        stores.rows.getState().rows.map((row) => [row.name, row.points]),
      ).toEqual([
        ["a", 1],
        ["b", 20],
        ["c", 30],
        ["d", 4],
      ]);
      await flush();
      expect(stores.total.getState().result).toEqual([
        { field: "points", available: true, sum: 55, rows: 4 },
      ]);
      expect(calls).toEqual(SUMMARIES_ONLY);
    });

    test("patchRows follows the Edit mode save rule: a saved row that no longer matches leaves, and a row not held is not added", async () => {
      const { memory, calls, actions, stores } = await mount(holdsAllRows);
      stores.query.dispatch(OPEN);
      await flush();
      Object.assign(calls, listNoCalls());
      const saved = await memory.writeRows([
        { id: "a", name: "a", status: "done", points: 1 },
        { id: "b", name: "b", status: "open", points: 2 },
      ]);
      actions.patchRows(saved);
      expect(names(stores.rows.getState().rows)).toEqual(["c"]);
      await flush();
      expect(calls).toEqual(SUMMARIES_ONLY);
    });

    test("removeRows drops the rows by key and reads only the summaries", async () => {
      const { memory, calls, actions, stores } = await mount(holdsAllRows);
      await memory.deleteRows(["b", "d"]);
      actions.removeRows(["b", "d"]);
      expect(names(stores.rows.getState().rows)).toEqual(["a", "c"]);
      await flush();
      expect(stores.count.getState().result).toBe(2);
      expect(calls).toEqual(SUMMARIES_ONLY);
    });

    test("while Edit mode is on every action waits, and one refresh runs when Edit mode ends", async () => {
      const { memory, calls, actions, stores } = await mount(holdsAllRows);
      stores.query.setEdit(true);
      expect(stores.query.getEdit()).toBe(true);
      const saved = await memory.writeRows([
        { id: "a", name: "a", status: "open", points: 10 },
      ]);
      await memory.deleteRows(["b"]);
      actions.refresh();
      actions.patchRows(saved);
      actions.removeRows(["b"]);
      await flush();
      expect(calls).toEqual(listNoCalls());
      expect(names(stores.rows.getState().rows)).toEqual(["a", "b", "c", "d"]);
      stores.query.setEdit(false);
      await flush();
      expect(calls).toEqual(refreshed);
      expect(
        stores.rows.getState().rows.map((row) => [row.name, row.points]),
      ).toEqual([
        ["a", 10],
        ["c", 3],
        ["d", 4],
      ]);
    });

    test("a removed row that was selected clears the selection, and an untouched one keeps it", async () => {
      const { actions, stores } = await mount(holdsAllRows);
      pick(stores.selection, "a");
      actions.removeRows(["b"]);
      expect(stores.selection.get().ids).toEqual(["a"]);
      actions.removeRows(["a"]);
      expect(stores.selection.get().ids).toEqual([]);
    });

    test("in a grouped table every action reads the groups again instead of patching, one request plus the summaries", async () => {
      for (const act of ["refresh", "patchRows", "removeRows"] as const) {
        const { calls, actions, stores } = await mount(holdsAllRows, "groups");
        if (act === "refresh") {
          actions.refresh();
        } else if (act === "patchRows") {
          actions.patchRows([{ id: "a", name: "a", status: "done" }]);
        } else {
          actions.removeRows(["a"]);
        }
        await flush();
        expect(calls).toEqual({ ...SUMMARIES_ONLY, groups: 1 });
        expect(stores.groups.get()?.getState().loaded).toBe(true);
      }
    });

    test("on a board every action reads the lanes and their counts again in one request each, plus the summaries", async () => {
      for (const act of ["refresh", "patchRows", "removeRows"] as const) {
        const { memory, calls, actions, stores } = await mount(
          holdsAllRows,
          "board",
        );
        await memory.deleteRows(["a"]);
        if (act === "refresh") {
          actions.refresh();
        } else if (act === "patchRows") {
          actions.patchRows([{ id: "b", name: "b", status: "open" }]);
        } else {
          actions.removeRows(["a"]);
        }
        await flush();
        expect(calls).toEqual({ ...SUMMARIES_ONLY, lanes: 1 });
        const lanes = stores.board.get()?.getState().lanes;
        expect(names(lanes?.get("open")?.rows ?? [])).toEqual(["c"]);
      }
    });
  });
}
