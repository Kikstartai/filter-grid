import { afterEach, describe, expect, test } from "bun:test";
import fc from "fast-check";

import { resolveGridLayout } from "./grid-state.ts";
import { createLocalGridStorage, type StoredGrid } from "./grid-storage.ts";
import {
  PERSISTED_LAYOUT,
  PERSISTED_LAYOUT_SCRIPT,
  type LayoutField,
  type LayoutPart,
  type LayoutPlan,
  type LayoutVariables,
} from "./persisted-layout.ts";
import { FC_PARAMS, FC_TIMEOUT } from "./query.fixture.ts";
import type { RowPanelSize } from "./row-panel-state.ts";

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
  const { listLayoutVariables, resolveRowPanelWidth } = PERSISTED_LAYOUT;
  const loaded = createLocalGridStorage(plan).load() as StoredGrid;
  const layout = resolveGridLayout(plan.fields, loaded.layout);
  const variables = listLayoutVariables(plan, {
    ...layout,
    columns: loaded.layout.columns ?? null,
  });
  const width = resolveRowPanelWidth(layout.rowPanel);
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

  test("a layout saved before a field was added and another removed paints the def's fields, the new one at its default", () => {
    const fields: LayoutField[] = [
      { key: "number", label: "#", width: 100 },
      { key: "title", label: "Title", width: 240 },
      { key: "team", label: "Team", width: 180 },
    ];
    const variables = runScript(
      { id: "tasks", fields, parts: ["columns"], url: null },
      {
        "filter-grid:tasks:columns": JSON.stringify([
          { key: "title", width: 390, visible: true, pinned: true },
          { key: "removed", width: 500, visible: true, pinned: true },
          { key: "number", width: 120, visible: false, pinned: false },
        ]),
      },
    );
    expect(variables).toMatchObject({
      "--fg-tasks-title-w": "390px",
      "--fg-tasks-title-o": "1",
      "--fg-tasks-title-s": "0px",
      "--fg-tasks-number-d": "none",
      "--fg-tasks-team-w": "180px",
      "--fg-tasks-team-o": "2",
      "--fg-tasks-team-d": "flex",
      "--fg-tasks--cols": "570px",
      "--fg-tasks--pinned": "390px",
    });
    expect(
      Object.keys(variables).some((name) => name.includes("removed")),
    ).toBe(false);
  });
});

describe("the view type named in the address, before the first paint", () => {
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
      viewTypeName: "view-type",
      defaultViewType: "table",
      renderedViewType: "table",
      viewTypes: ["table", "list", "cards", "board"],
      emptyViewType: "table",
      editParam: ["edit", "1"],
      editViewType: "table",
      names: ["view-type", "q", "sort", "edit"],
      unsortedViewTypes: ["board"],
      ...url,
    },
  });
  const pending = {
    [name("frame")]: "none",
    [name("pending")]: "flex",
    [name("switch")]: "hidden",
  };

  test("a view type other than the default hides the frame and the switch and shows the placeholder", () => {
    expect(runScript(planFor(), {}, "?view-type=list")).toEqual(pending);
  });

  test("the board in a fixed order also hides the Sort button", () => {
    expect(runScript(planFor(), {}, "?view-type=board")).toEqual({
      ...pending,
      [name("sort")]: "none",
    });
    expect(
      runScript(planFor({ unsortedViewTypes: [] }), {}, "?view-type=board"),
    ).toEqual(pending);
  });

  test("the default view type, no view type and one the grid does not offer change nothing", () => {
    expect(runScript(planFor(), {}, "?view-type=table")).toEqual({});
    expect(runScript(planFor(), {}, "")).toEqual({});
    expect(runScript(planFor(), {}, "?view-type=gallery")).toEqual({});
    expect(
      runScript(planFor({ viewTypes: ["table"] }), {}, "?view-type=board"),
    ).toEqual({});
    expect(
      runScript(
        planFor({ defaultViewType: "board", renderedViewType: "board" }),
        {},
        "?view-type=board",
      ),
    ).toEqual({});
  });

  test("a server that rendered another view type than the address names hides it, a missing key naming the default", () => {
    const rendered = planFor({ renderedViewType: "list" });
    expect(runScript(rendered, {}, "")).toEqual(pending);
    expect(runScript(rendered, {}, "?view-type=list")).toEqual({});
  });

  test("an address with none of the grid's keys stands for the initial view, one with any for the default", () => {
    const initial = planFor({
      renderedViewType: "board",
      emptyViewType: "board",
    });
    expect(runScript(initial, {}, "")).toEqual({});
    expect(runScript(initial, {}, "?other=1")).toEqual({});
    expect(runScript(initial, {}, "?q=acme")).toEqual(pending);
  });

  test("an edit link that names no view stands for the table, as the URL sync reads it", () => {
    const list = planFor({ defaultViewType: "list", renderedViewType: "list" });
    expect(runScript(list, {}, "?edit=1")).toEqual(pending);
    expect(runScript(list, {}, "?edit=1&view-type=list")).toEqual({});
  });

  test("with nothing stored the script leaves the columns to the server's HTML", () => {
    const fields: LayoutField[] = [{ key: "title", label: "Title" }];
    expect(
      runScript(
        { id: "tasks", fields, parts: ["columns", "sidebar"], url: null },
        { "filter-grid:tasks:sidebar": "false" },
      ),
    ).toEqual({ "--fg-tasks--sidebar": "none" });
  });

  test("a prefixed grid reads only its own key", () => {
    const plan = planFor({
      viewTypeName: "a.view-type",
      names: ["a.view-type"],
    });
    expect(runScript(plan, {}, "?view-type=list")).toEqual({});
    expect(runScript(plan, {}, "?view-type=table&a.view-type=list")).toEqual(
      pending,
    );
  });

  test("a grid whose address is not its own reads none", () => {
    expect(
      runScript({ ...planFor(), url: null }, {}, "?view-type=board"),
    ).toEqual({});
  });
});
