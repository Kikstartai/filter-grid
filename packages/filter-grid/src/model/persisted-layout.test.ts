import { afterEach, describe, expect, test } from "bun:test";
import fc from "fast-check";

import {
  createColumnStore,
  createLocalStoragePersistence,
} from "./column-state.ts";
import {
  PERSISTED_LAYOUT,
  PERSISTED_LAYOUT_SCRIPT,
  type LayoutField,
  type LayoutPart,
  type LayoutPlan,
  type LayoutVariables,
} from "./persisted-layout.ts";
import { createPanelStore } from "./panel-state.ts";
import { FC_PARAMS, FC_TIMEOUT } from "./query.fixture.ts";
import { createRowPanelStore, type RowPanelSize } from "./row-panel-state.ts";

const PARTS: LayoutPart[] = ["columns", "sidebar", "row-panel"];
const KEYS = ["number", "title", "status", "team", "due_at"];
const DEFAULT_SIZE: RowPanelSize = { width: null, expanded: false };

class FakeElement {
  dataset: Record<string, string>;
  constructor(data: string) {
    this.dataset = { filterGrid: data };
  }
}

type Stored = Record<string, string | null>;

function installStorage(stored: Stored) {
  const localStorage = {
    getItem: (key: string) => stored[key] ?? null,
    setItem: () => undefined,
  };
  (globalThis as { window?: unknown }).window = { localStorage };
  return localStorage;
}

afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
});

function runScript(
  plan: LayoutPlan,
  stored: Stored,
  search = "",
): LayoutVariables {
  const localStorage = installStorage(stored);
  const variables: LayoutVariables = {};
  const document = {
    currentScript: new FakeElement(JSON.stringify(plan)),
    documentElement: {
      style: {
        setProperty: (name: string, value: string) => {
          variables[name] = value;
        },
      },
    },
  };
  new Function("window", "document", "HTMLElement", PERSISTED_LAYOUT_SCRIPT)(
    { localStorage, location: { search } },
    document,
    FakeElement,
  );
  return variables;
}

function readStores(plan: LayoutPlan, stored: Stored): LayoutVariables {
  installStorage(stored);
  const { layoutStorageKey, listLayoutVariables, resolveRowPanelWidth } =
    PERSISTED_LAYOUT;
  const key = (part: LayoutPart) => layoutStorageKey(plan.id, part);
  const columns = createColumnStore(
    plan.fields.map((field) => ({ ...field, type: "text" as const })),
    createLocalStoragePersistence(key("columns")),
  );
  const sidebar = createPanelStore(
    createLocalStoragePersistence<boolean>(key("sidebar")),
  );
  const rowPanel = createRowPanelStore(
    createLocalStoragePersistence<RowPanelSize>(key("row-panel")),
  );
  const variables = listLayoutVariables(plan, {
    columns: columns.getColumns(),
    sidebar: sidebar.getOpen(),
    rowPanel: rowPanel.get(),
  });
  const width = resolveRowPanelWidth(rowPanel.get());
  return { ...variables, [rowPanelName(plan)]: `${width}px` };
}

function rowPanelName(plan: LayoutPlan): string {
  const { gridVariable, toLayoutPrefix } = PERSISTED_LAYOUT;
  return gridVariable(toLayoutPrefix(plan.id), "row-panel");
}

function withDefaultPanel(
  plan: LayoutPlan,
  variables: LayoutVariables,
): LayoutVariables {
  const fallback = `${PERSISTED_LAYOUT.resolveRowPanelWidth(DEFAULT_SIZE)}px`;
  return { [rowPanelName(plan)]: fallback, ...variables };
}

const arbitraryField: fc.Arbitrary<LayoutField> = fc.record(
  {
    key: fc.constantFrom(...KEYS),
    label: fc.string({ maxLength: 30 }),
    width: fc.integer({ min: -100, max: 900 }),
    hidden: fc.boolean(),
    pinned: fc.boolean(),
  },
  { requiredKeys: ["key", "label"] },
);

const arbitraryFields = fc.uniqueArray(arbitraryField, {
  selector: (field) => field.key,
  minLength: 1,
  maxLength: KEYS.length,
});

const loose = fc.oneof(
  fc.boolean(),
  fc.double(),
  fc.string({ maxLength: 4 }),
  fc.constant(null),
);

const arbitraryColumns = fc.oneof(
  fc.array(
    fc.record(
      {
        key: fc.oneof(fc.constantFrom(...KEYS), fc.string({ maxLength: 4 })),
        width: fc.oneof(fc.integer({ min: -100, max: 900 }), loose),
        visible: loose,
        pinned: loose,
      },
      { requiredKeys: [] },
    ),
    { maxLength: 8 },
  ),
  fc.array(loose, { maxLength: 3 }),
  loose,
);

const arbitraryRowPanel = fc.oneof(
  fc.record(
    {
      width: fc.oneof(fc.integer({ min: 0, max: 2000 }), loose),
      expanded: loose,
    },
    { requiredKeys: [] },
  ),
  loose,
);

function arbitraryRaw(
  value: fc.Arbitrary<unknown>,
): fc.Arbitrary<string | null> {
  return fc.oneof(
    value.map((item) => JSON.stringify(item) ?? null),
    fc.string({ maxLength: 8 }),
    fc.constant(null),
  );
}

describe("the inline layout script", () => {
  test(
    "derives the same layout as the stores from any stored value, malformed included",
    () => {
      fc.assert(
        fc.property(
          arbitraryFields,
          arbitraryRaw(arbitraryColumns),
          arbitraryRaw(loose),
          arbitraryRaw(arbitraryRowPanel),
          (fields, columns, sidebar, rowPanel) => {
            const plan: LayoutPlan = {
              id: "tasks.v2",
              fields,
              parts: PARTS,
              url: null,
            };
            const { layoutStorageKey } = PERSISTED_LAYOUT;
            const stored: Stored = {
              [layoutStorageKey(plan.id, "columns")]: columns,
              [layoutStorageKey(plan.id, "sidebar")]: sidebar,
              [layoutStorageKey(plan.id, "row-panel")]: rowPanel,
            };
            expect(withDefaultPanel(plan, runScript(plan, stored))).toEqual(
              readStores(plan, stored),
            );
          },
        ),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test("sets nothing for a part the application persists itself", () => {
    const fields: LayoutField[] = [{ key: "title", label: "Title" }];
    const stored: Stored = {
      "filter-grid:tasks:columns": JSON.stringify([
        { key: "title", width: 300 },
      ]),
      "filter-grid:tasks:sidebar": "false",
      "filter-grid:tasks:row-panel": '{"width":500,"expanded":false}',
    };
    expect(
      runScript({ id: "tasks", fields, parts: [], url: null }, stored),
    ).toEqual({});
    expect(
      runScript({ id: "tasks", fields, parts: ["sidebar"], url: null }, stored),
    ).toEqual({ "--fg-tasks--sidebar": "none" });
  });

  test("names a grid's variables apart from another grid's, whatever its id", () => {
    const { toLayoutPrefix } = PERSISTED_LAYOUT;
    expect(toLayoutPrefix("tasks")).toBe("--fg-tasks");
    expect(toLayoutPrefix("a.b")).not.toBe(toLayoutPrefix("a_b"));
    expect(toLayoutPrefix("a b")).toMatch(/^--fg-[a-zA-Z0-9_-]+$/);
  });

  test("names a column's variables safely, whatever its key", () => {
    const { columnVariable } = PERSISTED_LAYOUT;
    expect(columnVariable("--fg-t", "title", "w")).toBe("--fg-t-title-w");
    expect(columnVariable("--fg-t", "customer.name", "w")).toMatch(
      /^--fg-t-[a-zA-Z0-9_-]+-w$/,
    );
    expect(columnVariable("--fg-t", "a.b", "w")).not.toBe(
      columnVariable("--fg-t", "a_b", "w"),
    );
  });

  test("places a pinned, a hidden and a widened column", () => {
    const fields: LayoutField[] = [
      { key: "number", label: "#", width: 100 },
      { key: "title", label: "Title", width: 240 },
      { key: "team", label: "Team" },
    ];
    const variables = runScript(
      { id: "tasks", fields, parts: ["columns"], url: null },
      {
        "filter-grid:tasks:columns": JSON.stringify([
          { key: "title", width: 390, pinned: true },
          { key: "team", visible: false },
        ]),
      },
    );
    expect(variables).toMatchObject({
      "--fg-tasks-title-w": "390px",
      "--fg-tasks-title-o": "1",
      "--fg-tasks-title-p": "sticky",
      "--fg-tasks-title-pin": "1",
      "--fg-tasks-number-o": "2",
      "--fg-tasks-number-p": "relative",
      "--fg-tasks-team-d": "none",
      "--fg-tasks-team-b": "none",
      "--fg-tasks-title-g": "inline-flex",
      "--fg-tasks-number-g": "none",
      "--fg-tasks-team-g": "none",
      "--fg-tasks--cols": "490px",
      "--fg-tasks--pinned": "390px",
    });
  });

  test("an immediate persistence whose load is async restores like any other, from its one load", async () => {
    const fields = [{ key: "title", label: "Title", type: "text" as const }];
    let loads = 0;
    const columns = createColumnStore(fields, {
      immediate: true,
      load: async () => {
        loads += 1;
        return [{ key: "title", width: 300 }];
      },
      save: () => undefined,
    });
    expect(columns.getColumns()[0].width).not.toBe(300);
    await columns.restore();
    expect(columns.getColumns()[0].width).toBe(300);
    expect(loads).toBe(1);
  });

  test("an immediate async load that fails is the restore's failure, read once", async () => {
    let loads = 0;
    const panel = createPanelStore({
      immediate: true,
      load: () => {
        loads += 1;
        return Promise.reject(new Error("unavailable"));
      },
      save: () => undefined,
    });
    await expect(panel.restore()).rejects.toThrow("unavailable");
    expect(loads).toBe(1);
  });
});

describe("the layout named in the address, before the first paint", () => {
  const fields: LayoutField[] = [{ key: "title", label: "Title" }];
  const { gridVariable, toLayoutPrefix } = PERSISTED_LAYOUT;
  const name = (variable: "frame" | "pending" | "switch" | "sort") =>
    gridVariable(toLayoutPrefix("orders"), variable);
  const planFor = (
    url: Partial<NonNullable<LayoutPlan["url"]>> = {},
  ): LayoutPlan => ({
    id: "orders",
    fields,
    parts: [],
    url: {
      layoutName: "layout",
      defaultDisplay: "table",
      renderedLayout: "table",
      layouts: ["table", "list", "board"],
      fixedBoardOrder: true,
      ...url,
    },
  });
  const pending = {
    [name("frame")]: "none",
    [name("pending")]: "flex",
    [name("switch")]: "hidden",
  };

  test("a layout other than the default hides the frame and the switch and shows the placeholder", () => {
    expect(runScript(planFor(), {}, "?layout=list")).toEqual(pending);
  });

  test("the board in a fixed order also hides the Sort button", () => {
    expect(runScript(planFor(), {}, "?layout=board")).toEqual({
      ...pending,
      [name("sort")]: "none",
    });
    expect(
      runScript(planFor({ fixedBoardOrder: false }), {}, "?layout=board"),
    ).toEqual(pending);
  });

  test("the default layout, no layout and an unknown layout change nothing", () => {
    expect(runScript(planFor(), {}, "?layout=table")).toEqual({});
    expect(runScript(planFor(), {}, "")).toEqual({});
    expect(runScript(planFor(), {}, "?layout=gallery")).toEqual({});
    expect(
      runScript(
        planFor({ defaultDisplay: "board", renderedLayout: "board" }),
        {},
        "?layout=board",
      ),
    ).toEqual({});
  });

  test("a server that rendered another layout than the address names hides it, a missing key naming the default", () => {
    const rendered = planFor({ renderedLayout: "list" });
    expect(runScript(rendered, {}, "")).toEqual(pending);
    expect(runScript(rendered, {}, "?layout=list")).toEqual({});
  });

  test("a prefixed grid reads only its own key", () => {
    const plan = planFor({ layoutName: "a.layout" });
    expect(runScript(plan, {}, "?layout=list")).toEqual({});
    expect(runScript(plan, {}, "?layout=table&a.layout=list")).toEqual(pending);
  });

  test("a grid whose address is not its own reads none", () => {
    expect(runScript({ ...planFor(), url: null }, {}, "?layout=board")).toEqual(
      {},
    );
  });
});
