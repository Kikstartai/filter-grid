import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import { TEST_GRID_DEF } from "./fields.fixture.ts";
import {
  normalizeGridState,
  readGridQuery,
  resolveGridLayout,
  resolveUrlState,
  toGridQuery,
  toViewSnapshot,
  type GridState,
} from "./grid-state.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";
import { FC_PARAMS, FC_TIMEOUT } from "./query.fixture.ts";
import {
  addSavedView,
  validateViewName,
  createViewId,
  getMatchingView,
  isViewModified,
  normalizeSavedViews,
  normalizeViewName,
  overwriteSavedView,
  removeSavedView,
  renameSavedView,
  type ColumnState,
  type SavedView,
  type ViewSnapshot,
} from "./saved-views.ts";

const DEF = TEST_GRID_DEF;
const CAPABILITIES = createMemoryDataSource(DEF, []).capabilities;

const COLUMNS: ColumnState[] = resolveGridLayout(DEF.fields).columns.map(
  (column) =>
    column.key === "name" ? { ...column, width: 200, pinned: true } : column,
);

function stateAt(queryString: string, columns = COLUMNS): GridState {
  const query = toGridQuery(
    resolveUrlState(
      DEF,
      CAPABILITIES,
      readGridQuery(DEF, queryString),
      "table",
    ),
  );
  return { query, layout: { ...resolveGridLayout(DEF.fields), columns } };
}

const STATE = stateAt("sort=name.asc");

const read = (state: GridState) => toViewSnapshot(DEF, CAPABILITIES, state);

const normalizeState = (stored: unknown) =>
  normalizeGridState(DEF, CAPABILITIES, stored);

const SNAPSHOT: ViewSnapshot = read(STATE);

function withViews(...names: string[]): SavedView[] {
  return names.reduce<SavedView[]>(
    (views, name) => addSavedView(views, name, STATE),
    [],
  );
}

describe("saved view names", () => {
  test("trims and collapses spaces", () => {
    expect(normalizeViewName("  Open   orders ")).toBe("Open orders");
  });

  test("refuses a blank name", () => {
    expect(validateViewName([], "   ")).toBe("view_name_blank");
  });

  test("refuses a name taken in any case", () => {
    expect(validateViewName(withViews("Open orders"), " open ORDERS")).toBe(
      "view_name_taken",
    );
  });

  test("a view keeps its own name on rename", () => {
    const views = withViews("Open orders");
    expect(validateViewName(views, "open orders", views[0].id)).toBeNull();
  });
});

describe("saved view list", () => {
  test("adds a view with a fresh id and the snapshot", () => {
    const views = withViews("A", "B");
    expect(views.map((view) => view.name)).toEqual(["A", "B"]);
    expect(new Set(views.map((view) => view.id)).size).toBe(2);
    expect(views[0].state).toEqual(STATE);
  });

  test("an add with a refused name changes nothing", () => {
    const views = withViews("A");
    expect(addSavedView(views, "a", STATE)).toBe(views);
  });

  test("a new id never repeats one left after a delete", () => {
    const views = removeSavedView(withViews("A", "B", "C"), "view-1");
    expect(views.map((view) => view.id)).not.toContain(createViewId(views));
  });

  test("renames one view and refuses a taken name", () => {
    const views = withViews("A", "B");
    expect(renameSavedView(views, views[0].id, " C ")[0].name).toBe("C");
    expect(renameSavedView(views, views[0].id, "b")).toBe(views);
  });

  test("deletes one view", () => {
    const views = withViews("A", "B");
    expect(
      removeSavedView(views, views[0].id).map((view) => view.name),
    ).toEqual(["B"]);
  });

  test("saving over a view replaces its state, not its name", () => {
    const views = withViews("A");
    const next = stateAt("view-type=list");
    expect(overwriteSavedView(views, views[0].id, next)[0]).toEqual({
      id: views[0].id,
      name: "A",
      state: next,
    });
  });
});

function patch(
  columns: ColumnState[],
  at: number,
  change: Partial<ColumnState>,
): ColumnState[] {
  return columns.map((column, index) =>
    index === at ? { ...column, ...change } : column,
  );
}

describe("modified", () => {
  const [view] = withViews("A");

  test("an equal snapshot is not modified", () => {
    expect(
      isViewModified(
        view,
        { query: SNAPSHOT.query, columns: [...SNAPSHOT.columns] },
        read,
      ),
    ).toBe(false);
  });

  test.each([
    ["the query", { ...SNAPSHOT, query: "sort=name.desc" }],
    ["the view", { ...SNAPSHOT, query: `${SNAPSHOT.query}&view-type=list` }],
    [
      "the column order",
      { ...SNAPSHOT, columns: [...SNAPSHOT.columns].reverse() },
    ],
    [
      "a width",
      { ...SNAPSHOT, columns: patch(SNAPSHOT.columns, 0, { width: 210 }) },
    ],
    [
      "the visibility",
      { ...SNAPSHOT, columns: patch(SNAPSHOT.columns, 1, { visible: false }) },
    ],
    [
      "a pin",
      { ...SNAPSHOT, columns: patch(SNAPSHOT.columns, 0, { pinned: true }) },
    ],
  ])("a change to %s is modified", (_, snapshot) => {
    expect(isViewModified(view, snapshot, read)).toBe(true);
  });

  test("the first matching view is the one applied", () => {
    const views = addSavedView(withViews("A"), "B", STATE);
    expect(getMatchingView(views, SNAPSHOT, read)?.name).toBe("A");
    expect(getMatchingView(views, { ...SNAPSHOT, query: "" }, read)).toBeNull();
  });
});

const columnArb = fc.record({
  key: fc.constantFrom("name", "status", "x"),
  width: fc.double(),
  visible: fc.boolean(),
  pinned: fc.boolean(),
});

const stateArb = fc.record({
  query: fc.oneof(
    fc.record({ search: fc.string({ maxLength: 6 }) }),
    fc.record({
      viewType: fc.constantFrom("table", "list", "cards", "board", "grid"),
    }),
    fc.anything(),
  ),
  layout: fc.oneof(
    fc.record({ columns: fc.array(columnArb, { maxLength: 4 }) }),
    fc.anything(),
  ),
});

const viewArb = fc.record({
  id: fc.string({ maxLength: 3 }),
  name: fc.string({ maxLength: 6 }),
  state: fc.oneof(stateArb, fc.anything()),
});

const storedArb = fc.oneof(
  fc.array(fc.oneof(viewArb, fc.anything()), { maxLength: 6 }),
  fc.anything(),
);

describe("normalizeSavedViews", () => {
  test("drops anything that is not a list of views", () => {
    expect(normalizeSavedViews(null, normalizeState)).toEqual([]);
    expect(normalizeSavedViews({ views: [] }, normalizeState)).toEqual([]);
    expect(
      normalizeSavedViews(
        [
          { id: "a", name: " ", state: STATE },
          { id: "b", name: "B", state: { query: 1 } },
          { id: "c", name: "C", state: STATE },
        ],
        normalizeState,
      ),
    ).toEqual([{ id: "c", name: "C", state: STATE }]);
  });

  test("a stored query is normalized as an address is, and Edit mode and the open row are dropped", () => {
    const [view] = normalizeSavedViews(
      [
        {
          id: "a",
          name: "A",
          state: {
            query: { ...STATE.query, viewType: "grid", edit: true, row: "7" },
            layout: { columns: [{ key: "name", width: -50 }] },
          },
        },
      ],
      normalizeState,
    );
    expect(view.state.query).toMatchObject({
      viewType: "table",
      edit: false,
      row: null,
    });
    expect(view.state.layout.columns[0]).toMatchObject({ key: "name" });
    expect(view.state.layout.columns).toHaveLength(DEF.fields.length);
  });

  test("keeps the first of a repeated id or name", () => {
    expect(
      normalizeSavedViews(
        [
          { id: "a", name: "A", state: stateAt("q=one") },
          { id: "a", name: "B", state: stateAt("q=two") },
          { id: "c", name: " a ", state: stateAt("q=three") },
        ],
        normalizeState,
      ).map((view) => view.state.query.search),
    ).toEqual(["one"]);
  });

  test(
    "is idempotent and keeps every list it returns through JSON",
    () => {
      fc.assert(
        fc.property(storedArb, (stored) => {
          const once = normalizeSavedViews(stored, normalizeState);
          expect(normalizeSavedViews(once, normalizeState)).toEqual(once);
          expect(
            normalizeSavedViews(
              JSON.parse(JSON.stringify(once)),
              normalizeState,
            ),
          ).toEqual(once);
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "returns unique ids and names that pass the name check",
    () => {
      fc.assert(
        fc.property(storedArb, (stored) => {
          const views = normalizeSavedViews(stored, normalizeState);
          expect(new Set(views.map((view) => view.id)).size).toBe(views.length);
          views.forEach((view, index) => {
            expect(
              validateViewName(views.slice(0, index), view.name),
            ).toBeNull();
          });
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );

  test(
    "keeps every list the actions build",
    () => {
      fc.assert(
        fc.property(
          fc.array(fc.string({ maxLength: 5 }), { maxLength: 6 }),
          (names) => {
            const views = names.reduce<SavedView[]>(
              (list, name) => addSavedView(list, name, STATE),
              [],
            );
            expect(normalizeSavedViews(views, normalizeState)).toEqual(views);
          },
        ),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});
