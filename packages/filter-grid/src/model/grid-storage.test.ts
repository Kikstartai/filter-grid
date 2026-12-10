import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import {
  createColumnStore,
  defaultColumns,
  patchColumn,
} from "./column-state.ts";
import { TEST_GRID_DEF } from "./fields.fixture.ts";
import {
  createLocalGridStorage,
  createStorageSync,
  type GridStorage,
  type StorageStores,
  type StoredGrid,
} from "./grid-storage.ts";
import {
  normalizeGridLayout,
  normalizeGridState,
  readGridQuery,
  resolveGridLayout,
  resolveUrlState,
  toGridQuery,
  type GridState,
} from "./grid-state.ts";
import { listLayoutStyles } from "./layout-styles.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";
import { createPanelStore } from "./panel-state.ts";
import { createRowPanelStore } from "./row-panel-state.ts";
import { createSavedViewStore } from "./saved-view-store.ts";
import { normalizeSavedViews, type SavedView } from "./saved-views.ts";

const DEF = TEST_GRID_DEF;
const CAPABILITIES = createMemoryDataSource(DEF, []).capabilities;

function createStores(): StorageStores {
  return {
    columns: createColumnStore(DEF.fields),
    sidebar: createPanelStore(),
    rowPanel: createRowPanelStore(),
    views: createSavedViewStore(),
  };
}

function normalize(stored: unknown) {
  const value = stored as Partial<StoredGrid>;
  return {
    layout: normalizeGridLayout(DEF.fields, value.layout),
    views: normalizeSavedViews(value.views, (state) =>
      normalizeGridState(DEF, CAPABILITIES, state),
    ),
  };
}

function stateAt(queryString: string): GridState {
  return {
    query: toGridQuery(
      resolveUrlState(
        DEF,
        CAPABILITIES,
        readGridQuery(DEF, queryString),
        "table",
      ),
    ),
    layout: resolveGridLayout(DEF.fields),
  };
}

const MINE: SavedView = {
  id: "view-1",
  name: "Mine",
  state: stateAt("f.status.in=open"),
};

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function installLocalStorage(): Map<string, string> {
  const items = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
    },
  };
  return items;
}

afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
});

describe("a storage adapter", () => {
  beforeEach(() => {
    (globalThis as { window?: unknown }).window = {};
  });

  test("an async storage restores the layout and the views on ready, and saves only after", async () => {
    const saved: StoredGrid[] = [];
    const columns = patchColumn(defaultColumns(DEF.fields), "name", {
      width: 300,
    });
    const storage: GridStorage = {
      load: async () => ({
        layout: { columns, sidebar: false },
        views: [MINE],
      }),
      save: (stored) => {
        saved.push(stored);
      },
    };
    const stores = createStores();
    const sync = createStorageSync(storage, stores, normalize);
    expect(saved).toEqual([]);
    await sync.ready();
    expect(stores.columns.getColumns()).toEqual(columns);
    expect(stores.sidebar.getOpen()).toBe(false);
    expect(stores.views.getState().views).toEqual([MINE]);
    expect(saved).toEqual([]);
    stores.sidebar.setOpen(true);
    await wait(0);
    expect(saved).toHaveLength(1);
    expect(saved[0].layout).toEqual({ columns, sidebar: true });
  });

  test("a part the user changes while an async load is out keeps the user's value, and is saved", async () => {
    const saved: StoredGrid[] = [];
    const storage: GridStorage = {
      load: async () => ({
        layout: { sidebar: false, rowPanel: { width: 500, expanded: false } },
        views: [],
      }),
      save: (stored) => void saved.push(stored),
    };
    const stores = createStores();
    const sync = createStorageSync(storage, stores, normalize);
    stores.sidebar.setOpen(true);
    await sync.ready();
    expect(stores.sidebar.getOpen()).toBe(true);
    expect(stores.rowPanel.get().width).toBe(500);
    stores.views.setViews([MINE], null);
    await wait(0);
    expect(saved[0].layout).toEqual({
      sidebar: true,
      rowPanel: { width: 500, expanded: false },
    });
  });

  test("a save writes only the parts the user changed, so the defaults of the rest are never frozen", async () => {
    const saved: StoredGrid[] = [];
    const stores = createStores();
    const sync = createStorageSync(
      {
        load: () => ({ layout: {}, views: [] }),
        save: (stored) => void saved.push(stored),
      },
      stores,
      normalize,
    );
    await sync.ready();
    stores.sidebar.setOpen(false);
    await wait(0);
    expect(saved[0].layout).toEqual({ sidebar: false });
  });

  test("the row panel mounting while an async load is out is no change, so the stored width is applied", async () => {
    const stores = createStores();
    const sync = createStorageSync(
      {
        load: async () => ({
          layout: { rowPanel: { width: 500, expanded: false } },
          views: [],
        }),
        save: () => undefined,
      },
      stores,
      normalize,
    );
    stores.rowPanel.attach();
    await sync.ready();
    expect(stores.rowPanel.get().width).toBe(500);
  });

  test("a column hidden while an async load is out is saved once the load lands", async () => {
    const saved: StoredGrid[] = [];
    const stores = createStores();
    const sync = createStorageSync(
      {
        load: async () => ({ layout: { sidebar: false }, views: [] }),
        save: (stored) => void saved.push(stored),
      },
      stores,
      normalize,
    );
    const columns = patchColumn(stores.columns.getColumns(), "note", {
      visible: false,
    });
    stores.columns.setColumns(columns);
    await sync.ready();
    await wait(0);
    expect(saved[0].layout).toEqual({ sidebar: false, columns });
  });

  test("a failed save is written again by the next change", async () => {
    let fails = 1;
    const saved: StoredGrid[] = [];
    const stores = createStores();
    const sync = createStorageSync(
      {
        load: () => ({ layout: {}, views: [] }),
        save: (stored) => {
          if (fails-- > 0) {
            throw new Error("offline");
          }
          saved.push(stored);
        },
      },
      stores,
      normalize,
    );
    await sync.ready();
    stores.sidebar.setOpen(false);
    await wait(0);
    stores.views.setViews([], null);
    await wait(0);
    expect(saved).toHaveLength(1);
    expect(saved[0].layout).toEqual({ sidebar: false });
  });

  test("on the server the storage is not read", async () => {
    delete (globalThis as { window?: unknown }).window;
    let loads = 0;
    createStorageSync(
      {
        load: () => {
          loads += 1;
          throw new Error("no window");
        },
        save: () => undefined,
      },
      createStores(),
      normalize,
    );
    expect(loads).toBe(0);
  });

  test("a view saved before views held a state is read from its query string and columns", () => {
    const columns = patchColumn(defaultColumns(DEF.fields), "note", {
      visible: false,
    });
    const [view] = normalize({
      views: [
        { id: "view-1", name: "Mine", query: "f.status.in=open", columns },
      ],
    }).views;
    expect(view.state.query.filters).toEqual(MINE.state.query.filters);
    expect(view.state.layout.columns).toEqual(columns);
  });

  test("a synchronous storage fills the layout before the first render, and the views on ready", async () => {
    const storage: GridStorage = {
      load: () => ({ layout: { sidebar: false }, views: [MINE] }),
      save: () => undefined,
    };
    const stores = createStores();
    const sync = createStorageSync(storage, stores, normalize);
    expect(stores.sidebar.getOpen()).toBe(false);
    expect(stores.views.getState().views).toEqual([]);
    await sync.ready();
    expect(stores.views.getState().views).toEqual([MINE]);
  });

  test("a failed load is tried again by the next ready, and nothing is saved meanwhile", async () => {
    let loads = 0;
    const saved: StoredGrid[] = [];
    const storage: GridStorage = {
      load: async () => {
        loads += 1;
        if (loads === 1) {
          throw new Error("offline");
        }
        return { layout: {}, views: [MINE] };
      },
      save: (stored) => {
        saved.push(stored);
      },
    };
    const stores = createStores();
    const sync = createStorageSync(storage, stores, normalize);
    await expect(Promise.all([sync.ready(), sync.ready()])).rejects.toThrow(
      "offline",
    );
    stores.views.setViews([], null);
    await wait(0);
    expect(saved).toEqual([]);
    await sync.ready();
    expect(loads).toBe(2);
    expect(stores.views.getState().views).toEqual([MINE]);
  });

  test("column changes are saved once after a pause", async () => {
    const saved: StoredGrid[] = [];
    const stores = createStores();
    const sync = createStorageSync(
      {
        load: () => ({ layout: {}, views: [] }),
        save: (stored) => void saved.push(stored),
      },
      stores,
      normalize,
    );
    await sync.ready();
    stores.columns.setColumns(
      patchColumn(stores.columns.getColumns(), "name", { width: 200 }),
    );
    stores.columns.setColumns(
      patchColumn(stores.columns.getColumns(), "name", { width: 220 }),
    );
    await wait(0);
    expect(saved).toEqual([]);
    await wait(250);
    expect(saved).toHaveLength(1);
    expect(
      saved[0].layout.columns?.find((column) => column.key === "name")?.width,
    ).toBe(220);
  });
});

describe("the default local storage", () => {
  test("round-trips the layout and the views, writes the styles, and never writes the query", async () => {
    const items = installLocalStorage();
    const storage = createLocalGridStorage(DEF);
    const layout = {
      columns: patchColumn(defaultColumns(DEF.fields), "note", {
        visible: false,
      }),
      sidebar: false,
      rowPanel: { width: 500, expanded: false },
    };
    await storage.save({ layout, views: [MINE] });
    expect([...items.keys()].sort()).toEqual([
      "filter-grid:things:columns",
      "filter-grid:things:row-panel",
      "filter-grid:things:sidebar",
      "filter-grid:things:styles",
      "filter-grid:things:views",
    ]);
    expect(JSON.parse(items.get("filter-grid:things:styles") ?? "")).toEqual(
      listLayoutStyles(DEF, layout),
    );
    const loaded = normalize(await storage.load());
    expect(loaded.layout).toEqual(layout);
    expect(loaded.views).toEqual([MINE]);
  });

  test("loading rewrites the styles for the def it now has", async () => {
    const items = installLocalStorage();
    items.set("filter-grid:things:sidebar", "false");
    items.set("filter-grid:things:styles", JSON.stringify({ "--fg-old": "1" }));
    await createLocalGridStorage(DEF).load();
    expect(JSON.parse(items.get("filter-grid:things:styles") ?? "")).toEqual(
      listLayoutStyles(DEF, { sidebar: false }),
    );
  });

  test("on the server it loads nothing", async () => {
    expect(await createLocalGridStorage(DEF).load()).toEqual({
      layout: {},
      views: [],
    });
  });
});
