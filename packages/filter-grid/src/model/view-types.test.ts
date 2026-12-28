import { describe, expect, test } from "bun:test";

import { isSortOffered } from "./board.ts";
import { listGridCapabilities } from "./capabilities.ts";
import { ALL_FEATURES, createGridSource } from "./data-source.ts";
import { TEST_DEF } from "./grid-def.fixture.ts";
import { validateGridDef } from "./grid-def-validate.ts";
import type { BaseGridDef } from "./grid-def.ts";
import { normalizeGridState, readGridQuery } from "./grid-state.ts";
import { createGridStores } from "./grid-stores.ts";
import { NO_STORAGE, type StoredGrid } from "./grid-storage.ts";
import { defaultQuery } from "./query-actions.ts";
import { readUrlState } from "./url-state.ts";
import { VIEW_TYPES, type GridViewType } from "./view-types.ts";

function offer(...viewTypes: GridViewType[]): BaseGridDef {
  return { ...TEST_DEF, viewTypes };
}

const getRows = async () => ({ rows: [], nextCursor: null });

function mount(def: BaseGridDef, defaultViewType?: GridViewType) {
  return createGridStores(
    def,
    { getRows, getLanes: async () => ({ lanes: [] }) },
    { timeZone: "UTC", storage: NO_STORAGE, defaultViewType },
  );
}

describe("the view types a def offers", () => {
  test("a def that lists none offers the table alone", () => {
    const def = { ...TEST_DEF, viewTypes: undefined };
    expect(validateGridDef(def)).toBeNull();
    expect(listGridCapabilities(def).viewTypes).toEqual(["table"]);
  });

  test("an empty list, an unknown or repeated type and a board with no lane field are refused", () => {
    const refused: [BaseGridDef, string][] = [
      [offer(), ""],
      [offer("gallery" as GridViewType), "gallery"],
      [offer("toString" as GridViewType), "toString"],
      [offer("table", "list", "table"), "table"],
      [{ ...offer("table", "board"), laneField: undefined }, "board"],
    ];
    for (const [def, viewType] of refused) {
      expect(validateGridDef(def)).toEqual({
        code: "invalid_view_type",
        params: { grid: "things", viewType },
      });
    }
  });

  test("a server grid with no getLanes offers no board, and the table when nothing is left", () => {
    const offered = (def: BaseGridDef) =>
      createGridSource(def, { getRows }).capabilities.viewTypes;
    expect(offered(offer("cards", "board", "list"))).toEqual(["cards", "list"]);
    expect(offered(offer("board"))).toEqual(["table"]);
  });
});

describe("a view type the grid does not offer", () => {
  const def = offer("cards", "table");

  test("never enters the query store, whichever way it arrives", () => {
    const { state, meta } = mount(def);
    expect(state.query.getViewType()).toBe("cards");
    state.query.setViewType("board");
    expect(state.query.getViewType()).toBe("cards");
    state.query.replace(defaultQuery(def), "list", "push");
    expect(state.query.getViewType()).toBe("cards");
    meta.gridState.setState({ query: { viewType: "board" } });
    expect(state.query.getViewType()).toBe("cards");
    state.query.setViewType("table");
    expect(state.query.getViewType()).toBe("table");
  });

  test("falls back to the given default, or to the first listed type", () => {
    const { capabilities } = mount(def).state.query;
    const read = (search: string, fallback?: GridViewType) =>
      readUrlState(def, capabilities, search, fallback).viewType;
    expect(read("view-type=board")).toBe("cards");
    expect(read("view-type=board", "table")).toBe("table");
    expect(read("view-type=board", "list")).toBe("cards");
    expect(mount(def, "table").state.query.defaultViewType).toBe("table");
    expect(mount(def, "board").state.query.defaultViewType).toBe("cards");
  });

  test("in a saved view or an address opens the default", () => {
    const { capabilities } = mount(def).state.query;
    const stored = { query: { viewType: "board" } };
    expect(normalizeGridState(def, capabilities, stored)?.query.viewType).toBe(
      "cards",
    );
    expect("viewType" in readGridQuery(def, "view-type=board")).toBe(false);
  });

  test("in a stored view opens the provider's default, as an address does", async () => {
    const { storage, state } = createGridStores(
      offer("table", "cards", "board"),
      { getRows },
      {
        timeZone: "UTC",
        defaultViewType: "cards",
        storage: {
          ...NO_STORAGE,
          load: () =>
            ({
              views: [
                {
                  id: "lanes",
                  name: "Lanes",
                  state: { query: { viewType: "board" } },
                },
              ],
            }) as unknown as StoredGrid,
        },
      },
    );
    await storage.ready();
    const [view] = state.views.getState().views;
    expect(view.state.query.viewType).toBe("cards");
  });
});

describe("Edit mode", () => {
  test("an edit link opens the view type that edits, and does nothing where none does", () => {
    const edited = offer("cards", "table");
    const plain = offer("cards", "list");
    expect(
      readUrlState(edited, listGridCapabilities(edited), "edit=1"),
    ).toMatchObject({ viewType: "table", edit: true });
    expect(
      readUrlState(plain, listGridCapabilities(plain), "edit=1"),
    ).toMatchObject({ viewType: "cards", edit: false });
  });
});

test("Sort is offered everywhere but on lanes read in manual order", () => {
  const def: BaseGridDef = {
    ...TEST_DEF,
    reorderField: "rank",
    fields: TEST_DEF.fields.map((field) =>
      field.key === "id" ? { ...field, type: "text" } : field,
    ),
  };
  const source = {
    capabilities: listGridCapabilities(def),
    features: ALL_FEATURES,
  };
  const offered = Object.keys(VIEW_TYPES).filter((viewType) =>
    isSortOffered(def, defaultQuery(def), source, viewType as GridViewType),
  );
  expect(offered).toEqual(["table", "list", "cards"]);
});
