import { describe, expect, test } from "bun:test";
import type { GridCell, InlineEdit } from "@ui-sdk/core";

import {
  createQueryStore,
  createRowStore,
  defaultQuery,
  type CellEdit,
  type GridRow,
  type SaveEditsResult,
} from "@kikstart/query-grid";
import { createMemorySource } from "@kikstart/query-grid/memory";

import type { FieldDef, GridDef } from "../../components/fields.ts";
import type { CellBounds, EditSheet } from "../../components/grid-edit.ts";
import { DEFAULT_MESSAGES } from "../../components/messages.tsx";
import { createEditSession } from "./edit-session.ts";

const FIELDS: FieldDef[] = [
  { key: "id", label: "ID", type: "id" },
  { key: "title", label: "Title", type: "text" },
  { key: "owner", label: "Owner", type: "text" },
  { key: "note", label: "Note", type: "text", nullable: true },
  { key: "points", label: "Points", type: "integer" },
];
const DEF: GridDef = {
  id: "tasks",
  fields: FIELDS,
  defaultSort: [{ field: "title", direction: "asc" }],
  searchFields: ["title"],
};
const ROWS: GridRow[] = ["a", "b", "c"].map((id) => ({
  id,
  title: `Title ${id}`,
  owner: `Owner ${id}`,
  note: null,
  points: 1,
}));
const TEXT = { messages: DEFAULT_MESSAGES, locale: "en", currency: undefined };
const TITLE: GridCell = { row: 0, col: 1 };
const OWNER: GridCell = { row: 0, col: 2 };
const NOTE: GridCell = { row: 0, col: 3 };

interface Key {
  key: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
}

interface Pressed {
  handled: boolean;
  prevented: boolean;
}

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function setup(save?: (edits: CellEdit[]) => Promise<SaveEditsResult>) {
  const memory = createMemorySource(DEF, ROWS, {
    editable: ["title", "note", "points"],
  });
  const source = save ? { ...memory, saveEdits: save } : memory;
  const query = createQueryStore(
    DEF,
    source.capabilities,
    defaultQuery(DEF),
    "grid",
    true,
  );
  const rows = createRowStore(query, source, 50);
  rows.subscribe(() => undefined);
  await settle();
  const announced: string[] = [];
  let reloads = 0;
  const session = createEditSession({
    def: DEF,
    query,
    rows,
    reloadSummaries: () => {
      reloads += 1;
    },
    announce: (text) => announced.push(text),
    settings: {
      source,
      text: TEXT,
      editable: [],
      editLimit: 0,
    },
  });
  session.configure({
    source,
    text: TEXT,
    editable: ["title", "note", "points"],
    editLimit: 2,
  });

  const editor = { editing: null as string | null, text: "" };
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((listener) => listener());
  const finish = (commit: boolean) => {
    const id = editor.editing;
    if (id === null) {
      return false;
    }
    editor.editing = null;
    if (commit && editor.text !== session.text.readEditText(id)) {
      session.text.commitText(id, editor.text);
    }
    emit();
    return true;
  };
  const edit: InlineEdit = {
    editing: () => editor.editing,
    start: (id, details) => {
      editor.editing = id;
      editor.text = details?.text ?? session.text.readEditText(id);
      emit();
      return true;
    },
    keydown: () => false,
    dblclick: () => false,
    bindInput: () => () => undefined,
    inputKeydown: () => false,
    end: () => finish(true),
    cancel: () => {
      finish(false);
    },
  };
  session.text.attachEditor({
    edit,
    readEditing: () => editor.editing,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });

  const grid = {
    active: null as GridCell | null,
    range: null as [GridCell, GridCell] | null,
    bounds: null as CellBounds | null,
  };
  const sheet: EditSheet = {
    subscribe: () => () => undefined,
    getActive: () => grid.active,
    getBounds: () => grid.bounds,
    focusCell: (cell, keepRange) => {
      grid.active = cell;
      if (!keepRange) {
        grid.range = null;
        grid.bounds = null;
      }
    },
    selectRange: (anchor, end) => {
      grid.range = [anchor, end];
    },
    listRows: () => rows.getState().rows,
    listFields: () => FIELDS,
    getCellElement: () => null,
  };
  session.sheet.attach(sheet);

  const press = (cell: GridCell, key: Key): Pressed => {
    const pressed = { handled: false, prevented: false };
    const event = {
      key: key.key,
      shiftKey: key.shiftKey ?? false,
      ctrlKey: key.ctrlKey ?? false,
      metaKey: false,
      altKey: key.altKey ?? false,
      target: null,
      preventDefault: () => {
        pressed.prevented = true;
      },
      stopPropagation: () => undefined,
    } as unknown as KeyboardEvent;
    pressed.handled = session.keys.onCellKeyDown(event, cell);
    return pressed;
  };
  const select = (cell: GridCell) => {
    grid.active = cell;
    grid.bounds = null;
  };
  const draftOf = (row: string, field: string) =>
    session.drafts.getDraft(row, field);
  return {
    session,
    query,
    rows,
    editor,
    grid,
    press,
    select,
    draftOf,
    announced,
    reloads: () => reloads,
  };
}

describe("keys on a selected cell", () => {
  test("typing a character starts editing with that character as the new value", async () => {
    const { press, editor } = await setup();
    const pressed = press(TITLE, { key: "H" });
    expect(pressed).toEqual({ handled: true, prevented: true });
    expect(editor.editing).toBe("a\u0000title");
    expect(editor.text).toBe("H");
  });

  test("Space is a character like any other", async () => {
    const { press, editor } = await setup();
    press(TITLE, { key: " " });
    expect(editor.text).toBe(" ");
  });

  test("Enter and F2 start editing with the current text", async () => {
    const { press, editor } = await setup();
    press(TITLE, { key: "Enter" });
    expect(editor.text).toBe("Title a");
    press(TITLE, { key: "Escape" });
    press(TITLE, { key: "F2" });
    expect(editor.editing).toBe("a\u0000title");
    expect(editor.text).toBe("Title a");
  });

  test("Delete clears the cell, and a cell that can't be empty becomes invalid", async () => {
    const { press, draftOf, session } = await setup();
    session.drafts.setValue({ id: "a", field: "note" }, "x", null);
    press(NOTE, { key: "Delete" });
    expect(draftOf("a", "note")).toBeNull();
    press(TITLE, { key: "Delete" });
    expect(draftOf("a", "title")).toMatchObject({
      kind: "invalid",
      problem: { code: "required" },
    });
  });

  test("Backspace clears the cell and starts typing", async () => {
    const { press, editor } = await setup();
    press(TITLE, { key: "Backspace" });
    expect(editor.editing).toBe("a\u0000title");
    expect(editor.text).toBe("");
  });

  test("Tab and Shift+Tab move across editable cells, skip read-only ones and wrap rows", async () => {
    const { press, grid, select } = await setup();
    select(TITLE);
    press(TITLE, { key: "Tab" });
    expect(grid.active).toEqual(NOTE);
    press(NOTE, { key: "Tab" });
    expect(grid.active).toEqual({ row: 1, col: 1 });
    press({ row: 1, col: 1 }, { key: "Tab", shiftKey: true });
    expect(grid.active).toEqual(NOTE);
    press(TITLE, { key: "Tab", shiftKey: true });
    expect(grid.active).toEqual(TITLE);
    press({ row: 2, col: 3 }, { key: "Tab" });
    expect(grid.active).toEqual({ row: 2, col: 3 });
  });

  test("with a range selected Tab moves within it", async () => {
    const { press, grid } = await setup();
    grid.bounds = { top: 0, left: 1, bottom: 1, right: 1 };
    press(TITLE, { key: "Tab" });
    expect(grid.active).toEqual({ row: 1, col: 1 });
    press({ row: 1, col: 1 }, { key: "Tab" });
    expect(grid.active).toEqual(TITLE);
  });

  test("Ctrl+Z undoes and Ctrl+Y or Ctrl+Shift+Z redoes, selecting the cell they change", async () => {
    const { press, session, draftOf, grid, select } = await setup();
    session.drafts.setValue({ id: "b", field: "title" }, "New", "Title b");
    expect(press(NOTE, { key: "z", ctrlKey: true }).prevented).toBe(true);
    expect(draftOf("b", "title")).toBeNull();
    expect(grid.active).toEqual({ row: 1, col: 1 });
    select(NOTE);
    press(NOTE, { key: "y", ctrlKey: true });
    expect(draftOf("b", "title")?.value).toBe("New");
    expect(grid.active).toEqual({ row: 1, col: 1 });
    press(NOTE, { key: "z", ctrlKey: true });
    press(NOTE, { key: "Z", ctrlKey: true, shiftKey: true });
    expect(draftOf("b", "title")?.value).toBe("New");
  });

  test("Ctrl+S saves the drafts and leaves Edit mode", async () => {
    const { press, session, query, rows, reloads } = await setup();
    session.drafts.setValue({ id: "a", field: "title" }, "Saved", "Title a");
    expect(press(TITLE, { key: "s", ctrlKey: true }).prevented).toBe(true);
    await settle();
    await settle();
    expect(query.getEdit()).toBe(false);
    expect(session.drafts.getSummary().changes).toBe(0);
    expect(rows.getState().rows[0].title).toBe("Saved");
    expect(reloads()).toBe(1);
  });

  test("a save patches the rows it wrote and drops one the query no longer matches", async () => {
    const { session, query, rows } = await setup();
    query.replace({ ...query.getQuery(), search: "title" });
    await settle();
    session.drafts.setValue({ id: "a", field: "title" }, "Gone", "Title a");
    session.drafts.setValue({ id: "b", field: "note" }, "Kept", null);
    expect(await session.saving.save(true)).toBe(true);
    expect(rows.getState().rows.map((row) => [row.id, row.note])).toEqual([
      ["b", "Kept"],
      ["c", null],
    ]);
  });

  test("Ctrl+S while Save is unavailable announces the reason and moves to the first problem", async () => {
    const { press, session, query, grid, announced } = await setup();
    press(TITLE, { key: "s", ctrlKey: true });
    expect(announced).toEqual(["Nothing has changed."]);
    session.drafts.setValue({ id: "c", field: "title" }, "", "Title c");
    press(TITLE, { key: "s", ctrlKey: true });
    await settle();
    expect(announced[1]).toBe("Fix the marked cell before saving.");
    expect(grid.active).toEqual({ row: 2, col: 1 });
    expect(query.getEdit()).toBe(true);
  });

  test("Escape never leaves Edit mode and keeps the selection", async () => {
    const { press, query, grid, select } = await setup();
    select(TITLE);
    expect(press(TITLE, { key: "Escape" }).handled).toBe(true);
    expect(grid.active).toEqual(TITLE);
    expect(query.getEdit()).toBe(true);
  });

  test("the menu keys, the arrows and the other moves are left to the grid", async () => {
    const { press } = await setup();
    for (const key of ["ContextMenu", "ArrowDown", "Home", "PageDown"]) {
      expect(press(TITLE, { key })).toEqual({
        handled: false,
        prevented: false,
      });
    }
    expect(press(TITLE, { key: "F10", shiftKey: true }).handled).toBe(false);
    expect(press(TITLE, { key: "a", ctrlKey: true }).handled).toBe(false);
  });

  test("typing, Enter, F2, Delete and Backspace on a read-only cell change nothing and say why", async () => {
    const { press, editor, session, announced } = await setup();
    for (const key of ["x", "Enter", "F2", "Delete", "Backspace"]) {
      press(OWNER, { key });
      expect(editor.editing).toBeNull();
      expect(session.status.get().notice).toEqual({
        id: "a",
        field: "owner",
        reason: "Owner can't be edited.",
      });
    }
    expect(session.drafts.getSummary().changes).toBe(0);
    expect(announced).toHaveLength(5);
    press(OWNER, { key: "ArrowRight" });
    expect(session.status.get().notice).toBeNull();
  });

  test("a field declared editable whose type has no editor yet is read-only with its reason", async () => {
    const { press, editor, session } = await setup();
    press({ row: 0, col: 4 }, { key: "5" });
    expect(editor.editing).toBeNull();
    expect(session.status.get().notice?.reason).toBe(
      "Points can't be edited here yet.",
    );
  });
});

describe("keys while editing", () => {
  test("in typing mode the arrows save and move", async () => {
    const { press, editor, grid, select, draftOf } = await setup();
    select(TITLE);
    press(TITLE, { key: "A" });
    editor.text = "Ab";
    expect(press(TITLE, { key: "ArrowRight" }).prevented).toBe(true);
    expect(editor.editing).toBeNull();
    expect(draftOf("a", "title")?.value).toBe("Ab");
    expect(grid.active).toEqual(OWNER);
    press(NOTE, { key: "n" });
    press(NOTE, { key: "ArrowDown" });
    expect(grid.active).toEqual({ row: 1, col: 3 });
  });

  test("in typing mode Shift+arrows save and extend the range", async () => {
    const { press, editor, grid, select, draftOf } = await setup();
    select(TITLE);
    press(TITLE, { key: "A" });
    press(TITLE, { key: "ArrowDown", shiftKey: true });
    expect(editor.editing).toBeNull();
    expect(draftOf("a", "title")?.value).toBe("A");
    expect(grid.range).toEqual([TITLE, { row: 1, col: 1 }]);
  });

  test("in caret mode the arrows, Home, End and Ctrl+arrows belong to the text", async () => {
    const { press, editor, select } = await setup();
    select(TITLE);
    press(TITLE, { key: "Enter" });
    for (const key of ["ArrowLeft", "ArrowUp", "Home", "End"]) {
      expect(press(TITLE, { key })).toEqual({
        handled: true,
        prevented: false,
      });
    }
    expect(press(TITLE, { key: "ArrowLeft", shiftKey: true }).prevented).toBe(
      false,
    );
    expect(press(TITLE, { key: "ArrowLeft", ctrlKey: true }).prevented).toBe(
      false,
    );
    expect(editor.editing).toBe("a\u0000title");
  });

  test("Ctrl+arrows, Home and End move the caret in typing mode too", async () => {
    const { press, editor } = await setup();
    press(TITLE, { key: "A" });
    for (const key of [
      { key: "ArrowLeft", ctrlKey: true },
      { key: "Home" },
      { key: "End" },
    ]) {
      expect(press(TITLE, key)).toEqual({ handled: true, prevented: false });
    }
    expect(editor.editing).not.toBeNull();
  });

  test("F2 switches between typing and caret mode", async () => {
    const { press, editor, grid, select } = await setup();
    select(TITLE);
    press(TITLE, { key: "A" });
    expect(press(TITLE, { key: "F2" }).prevented).toBe(true);
    expect(press(TITLE, { key: "ArrowRight" }).prevented).toBe(false);
    expect(editor.editing).not.toBeNull();
    press(TITLE, { key: "F2" });
    press(TITLE, { key: "ArrowRight" });
    expect(editor.editing).toBeNull();
    expect(grid.active).toEqual(OWNER);
  });

  test("Enter saves and moves down, Shift+Enter up", async () => {
    const { press, editor, grid, select, draftOf } = await setup();
    select({ row: 1, col: 1 });
    press({ row: 1, col: 1 }, { key: "X" });
    press({ row: 1, col: 1 }, { key: "Enter" });
    expect(draftOf("b", "title")?.value).toBe("X");
    expect(grid.active).toEqual({ row: 2, col: 1 });
    press({ row: 2, col: 1 }, { key: "Y" });
    press({ row: 2, col: 1 }, { key: "Enter", shiftKey: true });
    expect(draftOf("c", "title")?.value).toBe("Y");
    expect(grid.active).toEqual({ row: 1, col: 1 });
    expect(editor.editing).toBeNull();
  });

  test("Ctrl+Enter is left for range edits and changes nothing yet", async () => {
    const { press, editor } = await setup();
    press(TITLE, { key: "X" });
    expect(press(TITLE, { key: "Enter", ctrlKey: true }).prevented).toBe(true);
    expect(editor.editing).not.toBeNull();
  });

  test("Tab and Shift+Tab save and move to the next or previous editable cell", async () => {
    const { press, grid, select, draftOf } = await setup();
    select(TITLE);
    press(TITLE, { key: "X" });
    press(TITLE, { key: "Tab" });
    expect(draftOf("a", "title")?.value).toBe("X");
    expect(grid.active).toEqual(NOTE);
    press(NOTE, { key: "n" });
    press(NOTE, { key: "Tab", shiftKey: true });
    expect(draftOf("a", "note")?.value).toBe("n");
    expect(grid.active).toEqual(TITLE);
  });

  test("Escape cancels the edit in one press and leaves no draft", async () => {
    const { press, editor, grid, select, session } = await setup();
    select(TITLE);
    press(TITLE, { key: "Enter" });
    editor.text = "Changed";
    expect(press(TITLE, { key: "Escape" }).prevented).toBe(true);
    expect(editor.editing).toBeNull();
    expect(session.drafts.getSummary().changes).toBe(0);
    expect(grid.active).toEqual(TITLE);
  });

  test("Ctrl+Z belongs to the text box", async () => {
    const { press, editor, session } = await setup();
    session.drafts.setValue({ id: "b", field: "title" }, "New", "Title b");
    press(TITLE, { key: "A" });
    expect(press(TITLE, { key: "z", ctrlKey: true })).toEqual({
      handled: true,
      prevented: false,
    });
    expect(session.drafts.getSummary().changes).toBe(1);
    expect(editor.editing).not.toBeNull();
  });

  test("Ctrl+S saves the edit, then the drafts", async () => {
    const { press, editor, query, rows } = await setup();
    press(TITLE, { key: "A" });
    editor.text = "Typed";
    press(TITLE, { key: "s", ctrlKey: true });
    await settle();
    await settle();
    expect(rows.getState().rows.map((row) => row.title)).toContain("Typed");
    expect(query.getEdit()).toBe(false);
  });

  test("text that fails the field's check is kept as an invalid draft", async () => {
    const { press, editor, draftOf, session } = await setup();
    press(TITLE, { key: "Enter" });
    editor.text = "";
    press(TITLE, { key: "Enter" });
    expect(draftOf("a", "title")).toMatchObject({ kind: "invalid" });
    expect(session.problems.getUnavailableReason()).toBe(
      "Fix the marked cell before saving.",
    );
  });
});

describe("saving", () => {
  test("Save is unavailable while nothing has changed and over editLimit", async () => {
    const { session } = await setup();
    expect(session.problems.getUnavailableReason()).toBe(
      "Nothing has changed.",
    );
    for (const id of ["a", "b", "c"]) {
      session.drafts.setValue({ id, field: "title" }, "x", `Title ${id}`);
    }
    expect(session.problems.getUnavailableReason()).toBe(
      "At most 2 cells can be saved at once.",
    );
    expect(await session.saving.save()).toBe(false);
  });

  test("a conflict writes nothing, shows the current value and is settled by Keep mine", async () => {
    const { session, rows, query, grid, announced } = await setup();
    const cell = { id: "a", field: "title" };
    session.drafts.setValue(cell, "Mine", "Stale");
    expect(await session.saving.save()).toBe(false);
    expect(session.drafts.getDraft("a", "title")).toMatchObject({
      kind: "conflict",
      current: "Title a",
    });
    expect(announced).toContain("Nothing was saved. 1 cell needs attention.");
    expect(grid.active).toEqual(TITLE);
    expect(query.getEdit()).toBe(true);
    session.drafts.keepMine([cell]);
    expect(await session.saving.save()).toBe(true);
    await settle();
    expect(rows.getState().rows.map((row) => row.title)).toContain("Mine");
  });

  test("a refusal that matches no draft is said in the failure, not lost", async () => {
    const { session, announced } = await setup(async () => ({
      saved: false,
      failures: [
        { id: "gone", field: "title", code: "unknown_row", params: {} },
      ],
    }));
    session.drafts.setValue({ id: "a", field: "title" }, "x", "Title a");
    expect(await session.saving.save()).toBe(false);
    expect(session.status.get().failure).toBe(
      "Nothing was saved. That row no longer exists.",
    );
    expect(announced).toContain(
      "Nothing was saved. That row no longer exists.",
    );
  });

  test("Take theirs drops the draft", async () => {
    const { session } = await setup();
    session.drafts.setValue({ id: "a", field: "title" }, "Mine", "Stale");
    await session.saving.save();
    session.drafts.takeTheirs();
    expect(session.drafts.getSummary().changes).toBe(0);
  });

  test("while a save is in flight the cells take no keys and Cancel waits", async () => {
    let land: (result: SaveEditsResult) => void = () => undefined;
    const { session, press, editor, query } = await setup(
      () =>
        new Promise<SaveEditsResult>((resolve) => {
          land = resolve;
        }),
    );
    session.drafts.setValue({ id: "a", field: "title" }, "x", "Title a");
    const saving = session.saving.save();
    expect(press(NOTE, { key: "n" })).toEqual({
      handled: true,
      prevented: true,
    });
    expect(editor.editing).toBeNull();
    session.saving.cancel();
    expect(session.drafts.getSummary().changes).toBe(1);
    land({ saved: true, rows: [] });
    expect(await saving).toBe(true);
    expect(session.drafts.getSummary().changes).toBe(0);
    expect(query.getEdit()).toBe(false);
  });

  test("a failed request keeps the drafts and says so", async () => {
    const { session, query } = await setup(async () => {
      throw new Error("offline");
    });
    session.drafts.setValue({ id: "a", field: "title" }, "x", "Title a");
    expect(await session.saving.save()).toBe(false);
    expect(session.status.get().failure).toBe(
      "Nothing was saved. The request failed.",
    );
    expect(session.drafts.getSummary().changes).toBe(1);
    expect(query.getEdit()).toBe(true);
  });

  test("Cancel discards every draft and leaves without asking", async () => {
    const { session, query } = await setup();
    query.setGuard(session.leaving.guard);
    session.drafts.setValue({ id: "a", field: "title" }, "x", "Title a");
    session.saving.cancel();
    expect(session.drafts.getSummary().changes).toBe(0);
    expect(session.status.get().prompt).toBeNull();
    expect(query.getEdit()).toBe(false);
  });
});

describe("unsaved changes", () => {
  test("a query change with drafts is held for the prompt; Keep editing drops it", async () => {
    const { session, query } = await setup();
    query.setGuard(session.leaving.guard);
    query.replace({ ...query.getQuery(), search: "abc" });
    expect(session.status.get().prompt).toBeNull();
    query.replace({ ...query.getQuery(), search: null });
    session.drafts.setValue({ id: "a", field: "title" }, "x", "Title a");
    query.replace({ ...query.getQuery(), search: "abc" });
    expect(session.status.get().prompt).not.toBeNull();
    expect(query.getQuery().search).toBeNull();
    await session.leaving.answerPrompt("keep");
    expect(session.status.get().prompt).toBeNull();
    expect(query.getQuery().search).toBeNull();
    expect(session.drafts.getSummary().changes).toBe(1);
  });

  test("Save on a prompt whose drafts are already gone applies the change", async () => {
    const { session, query } = await setup();
    query.setGuard(session.leaving.guard);
    session.drafts.setValue({ id: "a", field: "title" }, "x", "Title a");
    query.replace({ ...query.getQuery(), search: "abc" });
    session.drafts.undo();
    await session.leaving.answerPrompt("save");
    expect(query.getQuery().search).toBe("abc");
  });

  test("Discard drops the drafts and applies the change", async () => {
    const { session, query } = await setup();
    query.setGuard(session.leaving.guard);
    session.drafts.setValue({ id: "a", field: "title" }, "x", "Title a");
    query.replace({ ...query.getQuery(), search: "abc" });
    await session.leaving.answerPrompt("discard");
    expect(query.getQuery().search).toBe("abc");
    expect(session.drafts.getSummary().changes).toBe(0);
    expect(query.getEdit()).toBe(true);
  });

  test("Save saves, then applies a query change and stays in Edit mode", async () => {
    const { session, query, rows } = await setup();
    query.setGuard(session.leaving.guard);
    session.drafts.setValue({ id: "a", field: "title" }, "Zed", "Title a");
    query.replace({ ...query.getQuery(), search: "Zed" });
    await session.leaving.answerPrompt("save");
    await settle();
    expect(query.getQuery().search).toBe("Zed");
    expect(query.getEdit()).toBe(true);
    expect(rows.getState().rows.map((row) => row.title)).toEqual(["Zed"]);
  });

  test("Save on a change that leaves Edit mode leaves it", async () => {
    const { session, query } = await setup();
    query.setGuard(session.leaving.guard);
    session.drafts.setValue({ id: "a", field: "title" }, "Zed", "Title a");
    query.setView("list");
    expect(query.getView()).toBe("grid");
    await session.leaving.answerPrompt("save");
    expect(query.getView()).toBe("list");
    expect(query.getEdit()).toBe(false);
  });

  test("a save that fails from the prompt drops the change and keeps the drafts", async () => {
    const { session, query } = await setup();
    query.setGuard(session.leaving.guard);
    session.drafts.setValue({ id: "a", field: "title" }, "Mine", "Stale");
    query.replace({ ...query.getQuery(), search: "abc" });
    await session.leaving.answerPrompt("save");
    expect(query.getQuery().search).toBeNull();
    expect(session.drafts.getSummary().conflicts).toBe(1);
  });

  test("leaving by a link is held the same way, and goes ahead when nothing is unsaved", async () => {
    const { session } = await setup();
    let left = 0;
    const leave = () => {
      left += 1;
    };
    expect(session.leaving.holdLeave(leave)).toBe(false);
    session.drafts.setValue({ id: "a", field: "title" }, "x", "Title a");
    expect(session.leaving.holdLeave(leave)).toBe(true);
    await session.leaving.answerPrompt("discard");
    expect(left).toBe(1);
  });
});
