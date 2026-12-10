import { describe, expect, test } from "bun:test";

import { NO_PERSISTENCE } from "./column-state.ts";
import { settle } from "./grid-def.fixture.ts";
import { createGridStores } from "./grid-stores.ts";
import { createMemorySource } from "./memory-source.ts";
import { SAMPLE_DEF, SAMPLE_ROWS } from "./sample.fixture.ts";

function createStores() {
  return createGridStores(
    SAMPLE_DEF,
    createMemorySource(SAMPLE_DEF, SAMPLE_ROWS),
    {
      queryString: "",
      timeZone: "UTC",
      holdsAllRows: true,
      columnPersistence: NO_PERSISTENCE,
      viewPersistence: NO_PERSISTENCE,
      sidebarPersistence: NO_PERSISTENCE,
      rowPanelPersistence: NO_PERSISTENCE,
    },
  );
}

describe("the group slot", () => {
  test("hands back one store while the query holds and a new one when its filters change", () => {
    const { state, actions } = createStores();
    const { groups } = state;
    expect(groups.read()).toBeNull();
    actions.dispatch({ type: "setGroup", field: "status" });
    const first = groups.read();
    expect(first).not.toBeNull();
    expect(groups.read()).toBe(first);
    actions.dispatch({
      type: "setFilter",
      filter: { field: "name", op: "contains", value: "a" },
    });
    const second = groups.read();
    expect(second).not.toBeNull();
    expect(second?.key).not.toBe(first?.key);
    expect(second?.store).not.toBe(first?.store);
    expect(groups.read()).toBe(second);
  });

  test("gives its store to get() only while it has readers, and tells a watcher when that changes", () => {
    const { state, actions } = createStores();
    const { groups } = state;
    actions.dispatch({ type: "setGroup", field: "status" });
    let heard = 0;
    groups.watch(() => {
      heard += 1;
    });
    expect(groups.get()).toBeNull();
    const stop = groups.subscribe(() => undefined);
    expect(groups.get()).toBe(groups.read()?.store ?? null);
    expect(groups.get()).not.toBeNull();
    stop();
    expect(groups.get()).toBeNull();
    expect(heard).toBe(2);
  });

  test("tells its readers when the query moves it to another store", () => {
    const { state, actions } = createStores();
    const { groups } = state;
    let heard = 0;
    groups.subscribe(() => {
      heard += 1;
    });
    actions.dispatch({ type: "setGroup", field: "status" });
    expect(heard).toBe(1);
    actions.dispatch({ type: "setGroup", field: null });
    expect(heard).toBe(2);
    expect(groups.get()).toBeNull();
  });
});

describe("the board slot", () => {
  test("a client grid's transitions seed its board, so it knows them before any read and never asks for them", async () => {
    const memory = createMemorySource(SAMPLE_DEF, SAMPLE_ROWS);
    const asked: boolean[] = [];
    const transitions: [string, string][] = [["open", "paid"]];
    const { state, actions } = createGridStores(
      SAMPLE_DEF,
      {
        ...memory,
        getLanes: (request, signal) => {
          asked.push(request.want.transitions === true);
          return memory.getLanes(request, signal);
        },
      },
      {
        queryString: "",
        timeZone: "UTC",
        holdsAllRows: true,
        transitions,
        columnPersistence: NO_PERSISTENCE,
        viewPersistence: NO_PERSISTENCE,
        sidebarPersistence: NO_PERSISTENCE,
        rowPanelPersistence: NO_PERSISTENCE,
      },
    );
    actions.setLayout("board");
    const board = state.board.read()?.store;
    expect(board?.getState().transitions).toEqual(transitions);
    board?.subscribe(() => undefined);
    await settle();
    expect(asked.length).toBeGreaterThan(0);
    expect(asked).not.toContain(true);
    expect(board?.getState().transitions).toEqual(transitions);
  });
});
