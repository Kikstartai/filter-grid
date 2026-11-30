import { describe, expect, test } from "bun:test";

import { createDraftStore, type DraftStore } from "./draft-store.ts";
import { EDIT_FIELDS } from "../model/edit.fixture.ts";

const TITLE = { id: "a", field: "title" };
const NOTE = { id: "a", field: "note" };
const OTHER = { id: "b", field: "title" };

function create(): DraftStore {
  return createDraftStore(
    (key) => EDIT_FIELDS.find((field) => field.key === key) ?? null,
  );
}

describe("the draft store", () => {
  test("a new value is a draft carrying the value the user saw", () => {
    const store = create();
    store.setValue(TITLE, "Hello", "Old");
    expect(store.getDraft("a", "title")).toMatchObject({
      kind: "changed",
      value: "Hello",
      expected: "Old",
    });
    expect(store.getSummary()).toMatchObject({ changes: 1, problems: 0 });
    expect(store.listEdits()).toEqual([
      { id: "a", field: "title", value: "Hello", expected: "Old" },
    ]);
  });

  test("saving the original value back removes the draft", () => {
    const store = create();
    store.setValue(TITLE, "Hello", "Old");
    store.setValue(TITLE, "Other", "Old");
    expect(store.getDraft("a", "title")?.expected).toBe("Old");
    store.setValue(TITLE, "Old", "Old");
    expect(store.getDraft("a", "title")).toBeNull();
    expect(store.getRow("a")).toBeNull();
    expect(store.getSummary().changes).toBe(0);
  });

  test("a value that fails the field's check is an invalid draft", () => {
    const store = create();
    store.setValue(TITLE, "", "Old");
    expect(store.getDraft("a", "title")).toMatchObject({
      kind: "invalid",
      problem: { code: "required", params: { field: "title" } },
    });
    expect(store.getSummary()).toMatchObject({
      changes: 1,
      problems: 1,
      invalid: 1,
    });
  });

  test("text that did not parse is kept with its reason", () => {
    const store = create();
    const problem = { code: "not_a_number", params: { field: "points" } };
    store.setInvalid({ id: "a", field: "points" }, "abc", problem, 4);
    expect(store.getDraft("a", "points")).toMatchObject({
      kind: "invalid",
      text: "abc",
      expected: 4,
      problem,
    });
    store.remove({ id: "a", field: "points" });
    expect(store.getSummary().changes).toBe(0);
  });

  test("a row's drafts keep their identity until that row changes", () => {
    const store = create();
    store.setValue(TITLE, "Hello", "Old");
    const row = store.getRow("a");
    store.setValue(OTHER, "World", "Old");
    expect(store.getRow("a")).toBe(row);
    store.setValue(NOTE, "More", null);
    expect(store.getRow("a")).not.toBe(row);
  });

  test("undo and redo walk one committed edit at a time and name the cells", () => {
    const store = create();
    store.setValue(TITLE, "One", "Old");
    store.setValue(TITLE, "Two", "Old");
    store.setValue(OTHER, "Three", "Old");
    expect(store.undo()).toEqual([OTHER]);
    expect(store.getDraft("b", "title")).toBeNull();
    expect(store.undo()).toEqual([TITLE]);
    expect(store.getDraft("a", "title")?.value).toBe("One");
    expect(store.undo()).toEqual([TITLE]);
    expect(store.getDraft("a", "title")).toBeNull();
    expect(store.undo()).toEqual([]);
    expect(store.getSummary()).toMatchObject({ canUndo: false, canRedo: true });
    expect(store.redo()).toEqual([TITLE]);
    expect(store.getDraft("a", "title")?.value).toBe("One");
    store.setValue(NOTE, "New", null);
    expect(store.getSummary().canRedo).toBe(false);
    expect(store.redo()).toEqual([]);
  });

  test("an edit that changes nothing is no undo step", () => {
    const store = create();
    store.setValue(TITLE, "Old", "Old");
    expect(store.getSummary().canUndo).toBe(false);
  });

  test("a refusal marks the cell, and editing it clears the mark", () => {
    const store = create();
    store.setValue(TITLE, "Hello", "Old");
    store.markFailures([
      { id: "a", field: "title", code: "not_editable", params: {} },
      { id: "z", field: "title", code: "unknown_row", params: {} },
    ]);
    expect(store.getDraft("a", "title")).toMatchObject({
      kind: "refused",
      problem: { code: "not_editable" },
    });
    expect(store.listProblems()).toHaveLength(1);
    store.setValue(TITLE, "Again", "Old");
    expect(store.getDraft("a", "title")).toMatchObject({
      kind: "changed",
      problem: null,
    });
  });

  test("a conflict holds the current value; keep mine writes against it", () => {
    const store = create();
    store.setValue(TITLE, "Mine", "Old");
    store.markFailures([
      {
        id: "a",
        field: "title",
        code: "conflict",
        params: {},
        current: "Theirs",
      },
    ]);
    expect(store.getDraft("a", "title")).toMatchObject({
      kind: "conflict",
      current: "Theirs",
    });
    store.keepMine([TITLE]);
    expect(store.getDraft("a", "title")).toMatchObject({
      kind: "changed",
      value: "Mine",
      expected: "Theirs",
    });
    expect(store.getSummary().problems).toBe(0);
  });

  test("take theirs drops the draft, and typing over a conflict keeps mine", () => {
    const store = create();
    store.setValue(TITLE, "Mine", "Old");
    store.setValue(OTHER, "Mine", "Old");
    store.markFailures([
      { id: "a", field: "title", code: "conflict", params: {}, current: "T1" },
      { id: "b", field: "title", code: "conflict", params: {}, current: "T2" },
    ]);
    store.setValue(TITLE, "Newer", "Old");
    expect(store.getDraft("a", "title")).toMatchObject({
      kind: "changed",
      value: "Newer",
      expected: "T1",
    });
    store.takeTheirs();
    expect(store.getDraft("b", "title")).toBeNull();
    expect(store.getSummary().changes).toBe(1);
  });

  test("keeping a value the cell already holds leaves no draft", () => {
    const store = create();
    store.setValue(TITLE, "Same", "Old");
    store.markFailures([
      {
        id: "a",
        field: "title",
        code: "conflict",
        params: {},
        current: "Same",
      },
    ]);
    store.keepMine();
    expect(store.getSummary().changes).toBe(0);
  });

  test("subscribers hear every change, and reset ends the history", () => {
    const store = create();
    let heard = 0;
    const stop = store.subscribe(() => {
      heard += 1;
    });
    store.setValue(TITLE, "Hello", "Old");
    store.undo();
    store.redo();
    store.reset();
    expect(heard).toBe(4);
    expect(store.getSummary()).toEqual({
      changes: 0,
      problems: 0,
      invalid: 0,
      conflicts: 0,
      canUndo: false,
      canRedo: false,
    });
    stop();
    store.setValue(TITLE, "Hello", "Old");
    expect(heard).toBe(4);
  });
});
