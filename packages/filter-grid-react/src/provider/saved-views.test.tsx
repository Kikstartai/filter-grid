import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import {
  isViewModified,
  type BaseGridDef,
  type ColumnPersistence,
  type HistoryWrite,
  type PresetViewDef,
  type SavedView,
  type ViewPersistence,
} from "@kikstart/filter-grid";

import { NO_PERSISTENCE, patchColumn } from "@kikstart/filter-grid";
import { TEST_GRID_DEF, TEST_ROWS } from "../ui/fields.fixture.ts";
import { createMemoryDataSource } from "../ui/grid.fixture.tsx";
import {
  useFilterGridActions,
  useFilterGridState,
  type FilterGridActions,
  type FilterGridState,
} from "./filter-grid-context.tsx";
import { StaticFilterGridProvider } from "./filter-grid-provider.tsx";
import { matchAppliedView, readViewSnapshot } from "./saved-view-actions.ts";
import { encodeStore, readUrlState } from "@kikstart/filter-grid";
import { createUrlSync } from "@kikstart/filter-grid";

const DEF = TEST_GRID_DEF;

interface Mounted {
  actions: FilterGridActions;
  state: FilterGridState;
}

function mount(
  queryString: string,
  viewPersistence?: ViewPersistence,
  def: BaseGridDef = DEF,
  columnPersistence: ColumnPersistence = NO_PERSISTENCE,
): Mounted {
  const captured: Mounted[] = [];
  function Capture() {
    captured.push({
      actions: useFilterGridActions(),
      state: useFilterGridState(),
    });
    return null;
  }
  renderToStaticMarkup(
    <StaticFilterGridProvider
      def={def}
      rows={TEST_ROWS}
      editable={["name"]}
      queryString={queryString}
      columnPersistence={columnPersistence}
      viewPersistence={viewPersistence}
    >
      <Capture />
    </StaticFilterGridProvider>,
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
  const { views, applied } = state.views.getState();
  const view = views.find((item) => item.id === applied?.id);
  if (!view) {
    throw new Error("no view applied");
  }
  return isViewModified(view, readViewSnapshot(state.query, state.columns));
}

const OPEN = "f.status.in=open&sort=total.asc&layout=list";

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
    const stored = JSON.parse(items.get("filter-grid:things:views") ?? "[]");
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
    await matchAppliedView(
      second.state.query,
      second.state.columns,
      second.state.views,
    );
    expect(second.state.views.getState().applied).toEqual({
      type: "saved",
      id: views[0].id,
    });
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
    const { views, applied } = state.views.getState();
    expect(views.map((view) => view.name)).toEqual(["Open"]);
    expect(applied).toEqual({ type: "saved", id: views[0].id });
  });

  test("applying a view pushes its query and layout to the URL and restores its columns", async () => {
    const mounted = mount(OPEN, memoryPersistence().persistence);
    const { actions, state } = mounted;
    const columns = patchColumn(state.columns.getColumns(), "total", {
      width: 240,
      pinned: true,
    });
    state.columns.setColumns(columns);
    await actions.saveView("Open");
    const writes: HistoryWrite[] = [];
    const sync = createUrlSync(state.query, (_, history) =>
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

  test("a view is not applied in Edit mode, where the query is locked", async () => {
    const { actions, state } = mount(OPEN, memoryPersistence().persistence);
    await actions.saveView("Open");
    const id = state.views.getState().views[0].id;
    actions.dispatch({ type: "reset" });
    state.views.setApplied(null);
    state.query.setLayout("table");
    state.query.setEdit(true);
    expect(state.query.getEdit()).toBe(true);
    const before = encodeStore(state.query);
    await actions.applyView(id);
    expect(encodeStore(state.query)).toBe(before);
    expect(state.views.getState().applied).toBeNull();
  });

  test("a view the def cannot hold falls back like a URL nobody answers", async () => {
    const source = createMemoryDataSource(DEF, TEST_ROWS);
    const stored = "f.gone.in=north&f.status.in=open";
    const mounted = mount(
      "",
      memoryPersistence([
        { id: "a", name: "North", query: stored, columns: [] },
      ]).persistence,
    );
    await mounted.actions.applyView("a");
    expect(mounted.state.query.getQuery()).toEqual(
      readUrlState(DEF, source.capabilities, stored).query,
    );
    expect(encodeStore(mounted.state.query)).toBe("");
    expect(isModified(mounted)).toBe(true);
  });

  test("any change marks the applied view modified, and saving over it clears that", async () => {
    const mounted = mount(OPEN, memoryPersistence().persistence);
    const { actions, state } = mounted;
    await actions.saveView("Open");
    const id = state.views.getState().views[0].id;
    actions.setLayout("board");
    expect(isModified(mounted)).toBe(true);
    await actions.saveOverView(id);
    expect(isModified(mounted)).toBe(false);
    expect(state.views.getState().views[0].query).toContain("layout=board");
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
      applied: null,
    });
  });
});

const BIG: PresetViewDef = {
  id: "view-1",
  label: "Big",
  filters: [{ field: "total", op: "gte", value: "100" }],
};
const UNNAMED: PresetViewDef = {
  id: "unnamed",
  label: "Unnamed",
  filters: [{ field: "note", op: "blank" }],
  sort: [{ field: "total", direction: "desc" }],
};
const PRESET_DEF: BaseGridDef = { ...DEF, views: [BIG, UNNAMED] };
const BIG_QUERY = "f.total.gte=100";

function mountPresets(queryString = "", persistence = memoryPersistence()) {
  return mount(queryString, persistence.persistence, PRESET_DEF);
}

describe("preset views", () => {
  test("applying a preset pushes its query, keeps the layout and the columns, and Back returns to the state before it", async () => {
    const { actions, state } = mountPresets("layout=list&f.status.in=open");
    const before = encodeStore(state.query);
    const columns = patchColumn(state.columns.getColumns(), "total", {
      width: 240,
    });
    state.columns.setColumns(columns);
    const writes: HistoryWrite[] = [];
    const sync = createUrlSync(state.query, (_, history) =>
      writes.push(history),
    );
    const stop = sync.start();
    await actions.applyPresetView(BIG.id);
    expect(encodeStore(state.query)).toBe(`${BIG_QUERY}&layout=list`);
    expect(writes).toEqual(["push"]);
    expect(state.columns.getColumns()).toEqual(columns);
    expect(state.views.getState().applied).toEqual({
      type: "preset",
      id: BIG.id,
    });
    expect(sync.navigate(before)).toBe(true);
    await matchAppliedView(state.query, state.columns, state.views);
    stop();
    expect(encodeStore(state.query)).toBe(before);
    expect(state.views.getState().applied).toBeNull();
  });

  test("a preset is not applied in Edit mode", async () => {
    const { actions, state } = mountPresets();
    state.query.setEdit(true);
    expect(state.query.getEdit()).toBe(true);
    const before = encodeStore(state.query);
    await actions.applyPresetView(BIG.id);
    expect(encodeStore(state.query)).toBe(before);
    expect(state.views.getState().applied).toBeNull();
  });

  test("on load a URL equal to a preset's query marks that preset applied, ahead of an equal saved view", async () => {
    const first = mountPresets(BIG_QUERY);
    await first.actions.saveView("Mine");
    const views = first.state.views.getState().views;
    const second = mountPresets(BIG_QUERY, memoryPersistence(views));
    await matchAppliedView(
      second.state.query,
      second.state.columns,
      second.state.views,
    );
    expect(second.state.views.getState().applied).toEqual({
      type: "preset",
      id: BIG.id,
    });
  });

  test("a preset is never saved, and saving the current view from a preset makes an ordinary saved view", async () => {
    const persistence = memoryPersistence();
    const { actions, state } = mountPresets("", persistence);
    await actions.applyPresetView(UNNAMED.id);
    expect(persistence.saved).toEqual([]);
    actions.dispatch({
      type: "setFilter",
      filter: { field: "region", op: "in", values: ["north"] },
    });
    expect(await actions.saveView("North unnamed")).toBeNull();
    expect(persistence.saved).toHaveLength(1);
    const [view] = persistence.saved[0];
    expect(view).toMatchObject({ id: "view-1", name: "North unnamed" });
    expect(state.views.getState().applied).toEqual({
      type: "saved",
      id: "view-1",
    });
  });

  test("a preset and a saved view that share an id are applied apart", async () => {
    const { actions, state } = mountPresets();
    await actions.saveView("Mine");
    expect(state.views.getState().views[0].id).toBe(BIG.id);
    await actions.applyPresetView(BIG.id);
    expect(state.views.getState().applied).toEqual({
      type: "preset",
      id: BIG.id,
    });
    await actions.applyView(BIG.id);
    expect(state.views.getState().applied).toEqual({
      type: "saved",
      id: BIG.id,
    });
    await actions.deleteView(BIG.id);
    await actions.applyPresetView(BIG.id);
    await actions.saveView("Again");
    await actions.applyPresetView(BIG.id);
    await actions.deleteView(state.views.getState().views[0].id);
    expect(state.views.getState().applied).toEqual({
      type: "preset",
      id: BIG.id,
    });
  });

  test("presets apply and match while the saved views cannot load", async () => {
    const offline: ViewPersistence = {
      load: () => Promise.reject(new Error("offline")),
      save: () => undefined,
    };
    const { actions, state } = mount(BIG_QUERY, offline, PRESET_DEF);
    await expect(
      matchAppliedView(state.query, state.columns, state.views),
    ).rejects.toThrow("offline");
    expect(state.views.getState().applied).toEqual({
      type: "preset",
      id: BIG.id,
    });
    await actions.applyPresetView(UNNAMED.id);
    expect(state.views.getState().applied).toEqual({
      type: "preset",
      id: UNNAMED.id,
    });
    expect(encodeStore(state.query)).toContain("f.note.blank");
  });

  test("restored while the store still holds the page's query, the view the URL then brings in is applied", async () => {
    const first = mountPresets(OPEN);
    await first.actions.saveView("Open");
    const views = first.state.views.getState().views;
    for (const [url, expected] of [
      [BIG_QUERY, { type: "preset", id: BIG.id }],
      [OPEN, { type: "saved", id: views[0].id }],
    ] as const) {
      const { state } = mountPresets("", memoryPersistence(views));
      await matchAppliedView(state.query, state.columns, state.views);
      expect(state.views.getState().applied).toBeNull();
      const sync = createUrlSync(state.query, () => undefined);
      expect(sync.navigate(url)).toBe(true);
      await matchAppliedView(state.query, state.columns, state.views);
      expect(state.views.getState().applied).toEqual(expected);
    }
  });

  test("a preset applied while the saved views are still loading stays applied", async () => {
    let finish: (views: unknown) => void = () => undefined;
    const slow: ViewPersistence = {
      load: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
      save: () => undefined,
    };
    const { actions, state } = mount(OPEN, slow, PRESET_DEF);
    const matching = matchAppliedView(state.query, state.columns, state.views);
    await actions.applyPresetView(UNNAMED.id);
    finish([]);
    await matching;
    expect(state.views.getState().applied).toEqual({
      type: "preset",
      id: UNNAMED.id,
    });
  });

  test("a URL equal to a preset still restores the stored columns and saved views", async () => {
    const first = mountPresets(OPEN);
    await first.actions.saveView("Open");
    const views = first.state.views.getState().views;
    const columns = patchColumn(first.state.columns.getColumns(), "total", {
      width: 240,
    });
    const stored: ColumnPersistence = {
      load: () => columns,
      save: () => undefined,
    };
    const { state } = mount(
      BIG_QUERY,
      memoryPersistence(views).persistence,
      PRESET_DEF,
      stored,
    );
    await matchAppliedView(state.query, state.columns, state.views);
    expect(state.views.getState().applied).toEqual({
      type: "preset",
      id: BIG.id,
    });
    expect(state.columns.getColumns()).toEqual(columns);
    expect(state.views.getState().views).toHaveLength(1);
  });

  test("a saved view may not take a preset's name", async () => {
    const { actions } = mountPresets();
    expect(await actions.saveView(" big ")).toBe("view_name_taken");
    expect(await actions.saveView("Mine")).toBeNull();
  });
});
