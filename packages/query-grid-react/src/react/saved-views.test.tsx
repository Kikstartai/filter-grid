import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import {
  isViewModified,
  type DataSource,
  type GuardedChange,
  type HistoryWrite,
  type SavedView,
  type ViewPersistence,
} from "@kikstart/query-grid";
import { createMemorySource } from "@kikstart/query-grid/memory";

import { NO_PERSISTENCE, patchColumn } from "../components/column-state.ts";
import { TEST_GRID_DEF, TEST_ROWS } from "../components/fields.fixture.ts";
import {
  useQueryGridActions,
  useQueryGridState,
  type QueryGridActions,
  type QueryGridState,
} from "./query-grid-context.tsx";
import { StaticQueryGridProvider } from "./query-grid-provider.tsx";
import { readViewSnapshot, restoreSavedViews } from "./saved-view-actions.ts";
import { encodeStore, readUrlState } from "./url-state.ts";
import { createUrlSync } from "./url-sync.ts";

const DEF = TEST_GRID_DEF;

interface Mounted {
  actions: QueryGridActions;
  state: QueryGridState;
}

function mount(
  queryString: string,
  viewPersistence?: ViewPersistence,
  source: DataSource = createMemorySource(DEF, TEST_ROWS),
): Mounted {
  const captured: Mounted[] = [];
  function Capture() {
    captured.push({
      actions: useQueryGridActions(),
      state: useQueryGridState(),
    });
    return null;
  }
  renderToStaticMarkup(
    <StaticQueryGridProvider
      def={DEF}
      source={source}
      queryString={queryString}
      columnPersistence={NO_PERSISTENCE}
      viewPersistence={viewPersistence}
    >
      <Capture />
    </StaticQueryGridProvider>,
  );
  return captured[0];
}

function memoryPersistence(initial: unknown = null) {
  const saved: SavedView[][] = [];
  const persistence: ViewPersistence = {
    load: () => initial,
    save: (views) => {
      saved.push(views);
    },
  };
  return { persistence, saved };
}

function isModified({ state }: Mounted): boolean {
  const { views, appliedId } = state.views.getState();
  const view = views.find((item) => item.id === appliedId);
  if (!view) {
    throw new Error("no view applied");
  }
  return isViewModified(view, readViewSnapshot(state.query, state.columns));
}

const OPEN = "f.status.any_of=open&sort=total.asc&view=list";

describe("saved view persistence", () => {
  const globals = globalThis as { window?: unknown };
  afterEach(() => {
    delete globals.window;
  });

  test("the provider keeps views in local storage under the def id by default", async () => {
    const items = new Map<string, string>();
    globals.window = {
      localStorage: {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => items.set(key, value),
      },
    };
    const { actions } = mount(OPEN);
    expect(await actions.saveView("Open")).toBeNull();
    const stored = JSON.parse(items.get("query-grid:things:views") ?? "[]");
    expect(stored).toMatchObject([{ name: "Open", query: OPEN }]);
  });

  test("an injected persistence is loaded and saved instead", async () => {
    const { persistence, saved } = memoryPersistence([
      { id: "a", name: "Kept", query: "", columns: [] },
    ]);
    const { actions, state } = mount(OPEN, persistence);
    await actions.saveView("Open");
    expect(saved.at(-1)?.map((view) => view.name)).toEqual(["Kept", "Open"]);
    expect(state.views.getState().views[0].columns).toHaveLength(
      DEF.fields.length,
    );
  });

  test("on load the first view equal to the current state is the applied one", async () => {
    const first = mount(OPEN, memoryPersistence().persistence);
    await first.actions.saveView("Open");
    const views = first.state.views.getState().views;
    const second = mount(OPEN, memoryPersistence(views).persistence);
    await restoreSavedViews(
      second.state.query,
      second.state.columns,
      second.state.views,
    );
    expect(second.state.views.getState().appliedId).toBe(views[0].id);
  });
});

describe("saved view safety", () => {
  test("two quick saves of one name keep one view", async () => {
    const { actions, state } = mount(OPEN, memoryPersistence().persistence);
    const results = await Promise.all([
      actions.saveView("Open"),
      actions.saveView("open"),
    ]);
    expect(results).toEqual([null, "view_name_taken"]);
    expect(state.views.getState().views).toHaveLength(1);
  });

  test("a failed load refuses to write, and the next action loads again", async () => {
    let fail = true;
    const saved: SavedView[][] = [];
    const { actions, state } = mount(OPEN, {
      load: () => {
        if (fail) {
          throw new Error("offline");
        }
        return [{ id: "a", name: "Kept", query: "", columns: [] }];
      },
      save: (views) => {
        saved.push(views);
      },
    });
    await expect(actions.saveView("Open")).rejects.toThrow("offline");
    expect(saved).toEqual([]);
    fail = false;
    await actions.saveView("Open");
    expect(state.views.getState().views.map((view) => view.name)).toEqual([
      "Kept",
      "Open",
    ]);
  });
});

describe("saved view actions", () => {
  test("saving names and applies the view, and refuses a taken or blank name", async () => {
    const { actions, state } = mount(OPEN, memoryPersistence().persistence);
    expect(await actions.saveView("  Open  ")).toBeNull();
    expect(await actions.saveView("open")).toBe("view_name_taken");
    expect(await actions.saveView(" ")).toBe("view_name_blank");
    const { views, appliedId } = state.views.getState();
    expect(views.map((view) => view.name)).toEqual(["Open"]);
    expect(appliedId).toBe(views[0].id);
  });

  test("applying a view pushes its query and view to the URL and restores its columns", async () => {
    const mounted = mount(OPEN, memoryPersistence().persistence);
    const { actions, state } = mounted;
    const columns = patchColumn(state.columns.getColumns(), "total", {
      width: 240,
      pinned: true,
    });
    state.columns.setColumns(columns);
    await actions.saveView("Open");
    const writes: HistoryWrite[] = [];
    const sync = createUrlSync(state.query, OPEN, (_, history) =>
      writes.push(history),
    );
    const stop = sync.start();
    actions.dispatch({ type: "reset" });
    state.columns.setColumns(patchColumn(columns, "total", { visible: false }));
    expect(isModified(mounted)).toBe(true);
    await actions.applyView(state.views.getState().views[0].id);
    stop();
    expect(encodeStore(state.query)).toBe(OPEN);
    expect(writes.at(-1)).toBe("push");
    expect(state.columns.getColumns()).toEqual(columns);
    expect(isModified(mounted)).toBe(false);
  });

  test("a view whose change the guard holds applies its columns and id once the change lands", async () => {
    const mounted = mount(OPEN, memoryPersistence().persistence);
    const { actions, state } = mounted;
    const columns = patchColumn(state.columns.getColumns(), "total", {
      width: 240,
    });
    state.columns.setColumns(columns);
    await actions.saveView("Open");
    const id = state.views.getState().views[0].id;
    actions.dispatch({ type: "reset" });
    state.columns.setColumns(patchColumn(columns, "total", { width: 120 }));
    state.views.setApplied(null);
    const held: GuardedChange[] = [];
    state.query.setGuard((change) => {
      held.push(change);
      return false;
    });
    await actions.applyView(id);
    expect(state.views.getState().appliedId).toBeNull();
    state.query.setGuard(null);
    held[0].apply();
    expect(encodeStore(state.query)).toBe(OPEN);
    expect(state.columns.getColumns()).toEqual(columns);
    expect(state.views.getState().appliedId).toBe(id);
  });

  test("a view whose held change is cancelled is not applied", async () => {
    const { actions, state } = mount(OPEN, memoryPersistence().persistence);
    await actions.saveView("Open");
    const id = state.views.getState().views[0].id;
    actions.dispatch({ type: "reset" });
    state.views.setApplied(null);
    const held: GuardedChange[] = [];
    state.query.setGuard((change) => {
      held.push(change);
      return false;
    });
    await actions.applyView(id);
    held[0].cancel();
    state.query.setGuard(null);
    const open = readUrlState(DEF, state.query.capabilities, OPEN);
    state.query.replace(open.query, open.view);
    expect(encodeStore(state.query)).toBe(OPEN);
    expect(state.views.getState().appliedId).toBeNull();
  });

  test("a view the source cannot answer falls back like a URL nobody answers", async () => {
    const memory = createMemorySource(DEF, TEST_ROWS);
    const { region: _, ...filterOps } = memory.capabilities.filterOps;
    const source: DataSource = {
      ...memory,
      capabilities: { ...memory.capabilities, filterOps },
    };
    const stored = "f.region.any_of=north&f.status.any_of=open";
    const mounted = mount(
      "",
      memoryPersistence([
        { id: "a", name: "North", query: stored, columns: [] },
      ]).persistence,
      source,
    );
    await mounted.actions.applyView("a");
    expect(mounted.state.query.getQuery()).toEqual(
      readUrlState(DEF, source.capabilities, stored).query,
    );
    expect(encodeStore(mounted.state.query)).toBe("f.status.any_of=open");
    expect(isModified(mounted)).toBe(true);
  });

  test("any change marks the applied view modified, and saving over it clears that", async () => {
    const mounted = mount(OPEN, memoryPersistence().persistence);
    const { actions, state } = mounted;
    await actions.saveView("Open");
    const id = state.views.getState().views[0].id;
    actions.setView("board");
    expect(isModified(mounted)).toBe(true);
    await actions.saveOverView(id);
    expect(isModified(mounted)).toBe(false);
    expect(state.views.getState().views[0].query).toContain("view=board");
  });

  test("renaming refuses a taken name, and deleting the applied view clears it", async () => {
    const { actions, state } = mount(OPEN, memoryPersistence().persistence);
    await actions.saveView("A");
    await actions.saveView("B");
    const [a, b] = state.views.getState().views;
    expect(await actions.renameView(a.id, "b")).toBe("view_name_taken");
    expect(await actions.renameView(a.id, "C")).toBeNull();
    await actions.deleteView(b.id);
    expect(state.views.getState()).toEqual({
      views: [{ ...a, name: "C" }],
      appliedId: null,
    });
  });
});
