import { describe, expect, test } from "bun:test";

import { createColumnStore, patchColumn } from "./column-state.ts";
import { TEST_GRID_DEF } from "./fields.fixture.ts";
import {
  createGridStateHandle,
  readGridQuery,
  resolveUrlState,
} from "./grid-state.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";
import { createPanelStore } from "./panel-state.ts";
import { defaultQuery } from "./query-actions.ts";
import { createQueryStore } from "./query-store.ts";
import { createRowPanelStore } from "./row-panel-state.ts";

const DEF = TEST_GRID_DEF;
const CAPABILITIES = createMemoryDataSource(DEF, []).capabilities;

function createHandle() {
  const stores = {
    query: createQueryStore(DEF, CAPABILITIES, defaultQuery(DEF)),
    columns: createColumnStore(DEF.fields),
    sidebar: createPanelStore(),
    rowPanel: createRowPanelStore(),
  };
  return { stores, handle: createGridStateHandle(stores) };
}

describe("the grid state", () => {
  test("a query and a layout set are read back, and each change is announced", () => {
    const { handle } = createHandle();
    let changes = 0;
    const stop = handle.subscribe(() => {
      changes += 1;
    });
    const columns = patchColumn(handle.getState().layout.columns, "name", {
      width: 250,
      visible: false,
    });
    handle.setState({
      query: {
        filters: [{ field: "status", op: "in", values: ["open"] }],
        viewType: "board",
      },
      layout: { columns, sidebar: false },
    });
    const state = handle.getState();
    expect(state.query.filters).toEqual([
      { field: "status", op: "in", values: ["open"] },
    ]);
    expect(state.query.viewType).toBe("board");
    expect(state.layout.columns).toEqual(columns);
    expect(state.layout.sidebar).toBe(false);
    expect(changes).toBe(3);
    stop();
    handle.setState({ layout: { sidebar: true } });
    expect(changes).toBe(3);
  });

  test("the state read twice without a change is the same object, and a change gives a new one", () => {
    const { handle, stores } = createHandle();
    const first = handle.getState();
    expect(handle.getState()).toBe(first);
    stores.rowPanel.attach();
    expect(handle.getState()).toBe(first);
    stores.sidebar.setOpen(false);
    expect(handle.getState()).not.toBe(first);
  });

  test("a patch that changes the rows starts at the first page, and one that only changes the view keeps the page", () => {
    const { handle } = createHandle();
    handle.setState({ query: { cursor: "abc" } });
    handle.setState({ query: { viewType: "list" } });
    expect(handle.getState().query.cursor).toBe("abc");
    handle.setState({
      query: { filters: [{ field: "status", op: "in", values: ["open"] }] },
    });
    expect(handle.getState().query.cursor).toBeNull();
  });

  test("a key passed as undefined keeps its value", () => {
    const { handle } = createHandle();
    handle.setState({ query: { search: "acme" } });
    handle.setState({ query: { search: undefined, viewType: "list" } });
    expect(handle.getState().query.search).toBe("acme");
  });

  test("a query the def cannot hold is normalized as an address is", () => {
    const { handle } = createHandle();
    handle.setState({
      query: { filters: [{ field: "nope", op: "eq", value: "x" }] },
    });
    expect(handle.getState().query.filters).toEqual([]);
  });
});

describe("a query read from an address", () => {
  test("names the view only when the address does", () => {
    expect(readGridQuery(DEF, "view-type=list")).toMatchObject({
      viewType: "list",
    });
    expect("viewType" in readGridQuery(DEF, "")).toBe(false);
  });

  test("a prefixed grid reads only its own keys", () => {
    expect(
      readGridQuery(DEF, "f.status.in=done&o.f.status.in=open", "o").filters,
    ).toEqual([{ field: "status", op: "in", values: ["open"] }]);
  });

  test("an edit link with a default view still opens the table", () => {
    expect(
      resolveUrlState(
        DEF,
        CAPABILITIES,
        { edit: true, viewType: "board" },
        "board",
      ),
    ).toMatchObject({ viewType: "board", edit: false });
    expect(
      resolveUrlState(DEF, CAPABILITIES, { edit: true }, "board"),
    ).toMatchObject({ viewType: "table", edit: true });
  });
});
