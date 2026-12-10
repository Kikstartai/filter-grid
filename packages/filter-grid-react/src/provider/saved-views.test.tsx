import { describe, expect, test } from "bun:test";

import {
  createUrlSync,
  encodeStore,
  isViewModified,
  patchColumn,
  readGridQuery,
  readUrlState,
  toViewSnapshot,
  type BaseGridDef,
  type ColumnState,
  type GridStorage,
  type HistoryWrite,
  type PresetViewDef,
  type SavedView,
} from "@kikstart/filter-grid";

import { TEST_GRID_DEF, TEST_ROWS } from "../ui/fields.fixture.ts";
import { createMemoryDataSource, createStillUrl } from "../ui/grid.fixture.tsx";
import type {
  FilterGridActions,
  FilterGridState,
} from "./filter-grid-context.tsx";
import { createGridSession } from "./filter-grid-provider.tsx";
import { matchAppliedView, readViewSnapshot } from "./saved-view-actions.ts";

const DEF = TEST_GRID_DEF;

interface Mounted {
  actions: FilterGridActions;
  state: FilterGridState;
  ready: () => Promise<void>;
}

function mount(
  queryString: string,
  storage: GridStorage = memoryStorage().storage,
  def: BaseGridDef = DEF,
): Mounted {
  const session = createGridSession(
    {
      def,
      rows: TEST_ROWS,
      editable: ["name"],
      initialState: { query: readGridQuery(def, queryString) },
      storage,
      children: null,
    },
    createMemoryDataSource(def, TEST_ROWS),
    createStillUrl(),
  );
  const { actions, state } = session.value;
  return { actions, state, ready: session.storage.ready };
}

function memoryStorage(views: unknown = [], columns?: ColumnState[]) {
  const saved: SavedView[][] = [];
  const storage: GridStorage = {
    load: () => ({
      layout: columns ? { columns } : {},
      views: views as SavedView[],
    }),
    save: (stored) => {
      saved.push(stored.views);
    },
  };
  return { storage, saved };
}

function storedView(id: string, name: string, queryString: string) {
  return {
    id,
    name,
    state: { query: readGridQuery(DEF, queryString), layout: {} },
  };
}

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function isModified({ state }: Mounted): boolean {
  const { views, applied } = state.views.getState();
  const view = views.find((item) => item.id === applied?.id);
  if (!view) {
    throw new Error("no view applied");
  }
  const { def, capabilities } = state.query;
  return isViewModified(
    view,
    readViewSnapshot(state.query, state.columns),
    (saved) => toViewSnapshot(def, capabilities, saved),
  );
}

const OPEN = "f.status.in=open&sort=total.asc&layout=list";

describe("saved view storage", () => {
  test("an injected storage is loaded and saved instead", async () => {
    const { storage, saved } = memoryStorage([storedView("a", "Kept", "")]);
    const { actions, state } = mount(OPEN, storage);
    await actions.saveView("Open");
    await settle();
    expect(saved.at(-1)?.map((view) => view.name)).toEqual(["Kept", "Open"]);
    expect(state.views.getState().views[0].state.layout.columns).toHaveLength(
      DEF.fields.length,
    );
  });

  test("a saved view holds the query, without Edit mode or the open row, and the layout", async () => {
    const { actions, state } = mount(`${OPEN}&row=1`);
    state.columns.setColumns(
      patchColumn(state.columns.getColumns(), "note", { visible: false }),
    );
    await actions.saveView("Open");
    const [view] = state.views.getState().views;
    expect(view.state.query).toMatchObject({
      filters: [{ field: "status", op: "in", values: ["open"] }],
      display: "list",
      edit: false,
      row: null,
    });
    expect(
      view.state.layout.columns.find((column) => column.key === "note")
        ?.visible,
    ).toBe(false);
  });
});

describe("saved view safety", () => {
  test("two quick saves of one name keep one view", async () => {
    const { actions, state } = mount(OPEN);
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
        return {
          layout: {},
          views: [storedView("a", "Kept", "") as SavedView],
        };
      },
      save: (stored) => {
        saved.push(stored.views);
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
    const { actions, state } = mount(OPEN);
    expect(await actions.saveView("  Open  ")).toBeNull();
    expect(await actions.saveView("open")).toBe("view_name_taken");
    expect(await actions.saveView(" ")).toBe("view_name_blank");
    const { views, applied } = state.views.getState();
    expect(views.map((view) => view.name)).toEqual(["Open"]);
    expect(applied).toEqual({ type: "saved", id: views[0].id });
  });

  test("a view is not applied in Edit mode, where the query is locked", async () => {
    const { actions, state } = mount(OPEN);
    await actions.saveView("Open");
    const id = state.views.getState().views[0].id;
    actions.dispatch({ type: "reset" });
    state.views.setApplied(null);
    state.query.setDisplay("table");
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
      memoryStorage([
        {
          id: "a",
          name: "North",
          state: {
            query: {
              filters: [
                { field: "gone", op: "in", values: ["north"] },
                { field: "status", op: "in", values: ["open"] },
              ],
            },
            layout: {},
          },
        },
      ]).storage,
    );
    await mounted.actions.applyView("a");
    expect(mounted.state.query.getQuery()).toEqual(
      readUrlState(DEF, source.capabilities, stored).query,
    );
    expect(encodeStore(mounted.state.query)).toBe("");
    expect(isModified(mounted)).toBe(false);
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

function mountPresets(queryString = "", storage = memoryStorage()) {
  return mount(queryString, storage.storage, PRESET_DEF);
}

describe("preset views", () => {
  test("applying a preset pushes its query, keeps the layout and the columns, and Back returns to the state before it", async () => {
    const { actions, state, ready } = mountPresets(
      "layout=list&f.status.in=open",
    );
    const before = encodeStore(state.query);
    const columns = patchColumn(state.columns.getColumns(), "total", {
      width: 240,
    });
    state.columns.setColumns(columns);
    const writes: HistoryWrite[] = [];
    const sync = createUrlSync(state.query, {
      ...createStillUrl(),
      read: () => before,
      write: (_, history) => {
        writes.push(history);
      },
    });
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
    await matchAppliedView(state.query, state.columns, state.views, ready);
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
    const second = mountPresets(BIG_QUERY, memoryStorage(views));
    await matchAppliedView(
      second.state.query,
      second.state.columns,
      second.state.views,
      second.ready,
    );
    expect(second.state.views.getState().applied).toEqual({
      type: "preset",
      id: BIG.id,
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
    const offline: GridStorage = {
      load: () => Promise.reject(new Error("offline")),
      save: () => undefined,
    };
    const { actions, state, ready } = mount(BIG_QUERY, offline, PRESET_DEF);
    await expect(
      matchAppliedView(state.query, state.columns, state.views, ready),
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
      const { state, ready } = mountPresets("", memoryStorage(views));
      await matchAppliedView(state.query, state.columns, state.views, ready);
      expect(state.views.getState().applied).toBeNull();
      const sync = createUrlSync(state.query, createStillUrl());
      expect(sync.navigate(url)).toBe(true);
      await matchAppliedView(state.query, state.columns, state.views, ready);
      expect(state.views.getState().applied).toEqual(expected);
    }
  });

  test("a preset applied while the saved views are still loading stays applied", async () => {
    let finish: () => void = () => undefined;
    const slow: GridStorage = {
      load: () =>
        new Promise((resolve) => {
          finish = () => resolve({ layout: {}, views: [] });
        }),
      save: () => undefined,
    };
    const { actions, state, ready } = mount(OPEN, slow, PRESET_DEF);
    const matching = matchAppliedView(
      state.query,
      state.columns,
      state.views,
      ready,
    );
    await actions.applyPresetView(UNNAMED.id);
    finish();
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
    const { state, ready } = mount(
      BIG_QUERY,
      memoryStorage(views, columns).storage,
      PRESET_DEF,
    );
    await matchAppliedView(state.query, state.columns, state.views, ready);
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
