import { describe, expect, test } from "bun:test";
import fc from "fast-check";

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

const COLUMNS: ColumnState[] = [
  { key: "name", width: 200, visible: true, pinned: true },
  { key: "status", width: 120, visible: false, pinned: false },
];

const SNAPSHOT: ViewSnapshot = { query: "sort=name.asc", columns: COLUMNS };

function withViews(...names: string[]): SavedView[] {
  return names.reduce<SavedView[]>(
    (views, name) => addSavedView(views, name, SNAPSHOT),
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
    expect(views[0]).toMatchObject(SNAPSHOT);
  });

  test("an add with a refused name changes nothing", () => {
    const views = withViews("A");
    expect(addSavedView(views, "a", SNAPSHOT)).toBe(views);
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

  test("saving over a view replaces its query and columns, not its name", () => {
    const views = withViews("A");
    const next: ViewSnapshot = { query: "view=list", columns: [] };
    expect(overwriteSavedView(views, views[0].id, next)[0]).toEqual({
      id: views[0].id,
      name: "A",
      ...next,
    });
  });
});

describe("modified", () => {
  const [view] = withViews("A");

  test("an equal snapshot is not modified", () => {
    expect(
      isViewModified(view, { query: SNAPSHOT.query, columns: [...COLUMNS] }),
    ).toBe(false);
  });

  test.each([
    ["the query", { ...SNAPSHOT, query: "sort=name.desc" }],
    ["the view", { ...SNAPSHOT, query: `${SNAPSHOT.query}&view=list` }],
    ["the column order", { ...SNAPSHOT, columns: [...COLUMNS].reverse() }],
    [
      "a width",
      { ...SNAPSHOT, columns: [{ ...COLUMNS[0], width: 210 }, COLUMNS[1]] },
    ],
    [
      "the visibility",
      { ...SNAPSHOT, columns: [COLUMNS[0], { ...COLUMNS[1], visible: true }] },
    ],
    [
      "a pin",
      { ...SNAPSHOT, columns: [{ ...COLUMNS[0], pinned: false }, COLUMNS[1]] },
    ],
  ])("a change to %s is modified", (_, snapshot) => {
    expect(isViewModified(view, snapshot)).toBe(true);
  });

  test("the first matching view is the one applied", () => {
    const views = addSavedView(withViews("A"), "B", SNAPSHOT);
    expect(getMatchingView(views, SNAPSHOT)?.name).toBe("A");
    expect(getMatchingView(views, { ...SNAPSHOT, query: "" })).toBeNull();
  });
});

const columnArb = fc.record({
  key: fc.string({ maxLength: 4 }),
  width: fc.double(),
  visible: fc.boolean(),
  pinned: fc.boolean(),
});

const viewArb = fc.record({
  id: fc.string({ maxLength: 3 }),
  name: fc.string({ maxLength: 6 }),
  query: fc.string({ maxLength: 10 }),
  columns: fc.array(fc.oneof(columnArb, fc.anything()), { maxLength: 4 }),
});

const storedArb = fc.oneof(
  fc.array(fc.oneof(viewArb, fc.anything()), { maxLength: 6 }),
  fc.anything(),
);

describe("normalizeSavedViews", () => {
  test("drops anything that is not a list of views", () => {
    expect(normalizeSavedViews(null)).toEqual([]);
    expect(normalizeSavedViews({ views: [] })).toEqual([]);
    expect(
      normalizeSavedViews([
        { id: "a", name: " ", query: "", columns: [] },
        { id: "b", name: "B", query: 1, columns: [] },
        { id: "c", name: "C", query: "", columns: [{ key: "x" }] },
      ]),
    ).toEqual([{ id: "c", name: "C", query: "", columns: [] }]);
  });

  test("drops a column whose width is not a whole positive number", () => {
    const column = { key: "name", visible: true, pinned: false };
    expect(
      normalizeSavedViews([
        {
          id: "a",
          name: "A",
          query: "",
          columns: [
            { ...column, width: -0 },
            { ...column, width: -50 },
            { ...column, width: 12.5 },
            { ...column, width: 120 },
          ],
        },
      ]),
    ).toEqual([
      { id: "a", name: "A", query: "", columns: [{ ...column, width: 120 }] },
    ]);
  });

  test("keeps the first of a repeated id or name", () => {
    expect(
      normalizeSavedViews([
        { id: "a", name: "A", query: "1", columns: [] },
        { id: "a", name: "B", query: "2", columns: [] },
        { id: "c", name: " a ", query: "3", columns: [] },
      ]).map((view) => view.query),
    ).toEqual(["1"]);
  });

  test(
    "is idempotent and keeps every list it returns through JSON",
    () => {
      fc.assert(
        fc.property(storedArb, (stored) => {
          const once = normalizeSavedViews(stored);
          expect(normalizeSavedViews(once)).toEqual(once);
          expect(normalizeSavedViews(JSON.parse(JSON.stringify(once)))).toEqual(
            once,
          );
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
          const views = normalizeSavedViews(stored);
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
              (list, name) => addSavedView(list, name, SNAPSHOT),
              [],
            );
            expect(normalizeSavedViews(views)).toEqual(views);
          },
        ),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});
