import { describe, expect, test } from "bun:test";

import type { CellEdit, SaveEditsResult } from "../model/edits.ts";
import { getField, type GridRow } from "../model/grid-def.ts";
import { createMemoryDataSource } from "../model/memory-source.fixture.ts";
import { defaultQuery } from "../model/query-actions.ts";
import { createQueryStore } from "../model/query-store.ts";
import { createRowPanelStore } from "../model/row-panel-state.ts";
import { createRowStore } from "../model/row-store.ts";
import { createRowEdit } from "./row-edit.ts";
import { DEF, ROWS, TEXT } from "./session/edit-session.fixture.ts";

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function setup(
  save?: (edits: CellEdit[]) => Promise<SaveEditsResult>,
  editLimit = 500,
) {
  const memory = createMemoryDataSource(DEF, ROWS, {
    editable: ["title", "note", "points"],
  });
  const calls: CellEdit[][] = [];
  const source = {
    ...memory,
    saveEdits: (edits: CellEdit[]) => {
      calls.push(edits);
      return save ? save(edits) : memory.saveEdits(edits);
    },
  };
  const query = createQueryStore(
    DEF,
    source.capabilities,
    defaultQuery(DEF),
    "table",
  );
  const rows = createRowStore(query, source, 50);
  rows.subscribe(() => undefined);
  await settle();
  const panel = createRowPanelStore({
    load: () => null,
    save: () => undefined,
  });
  const announced: string[] = [];
  const edit = createRowEdit({
    def: DEF,
    query,
    rows,
    panel,
    reloadSummaries: () => undefined,
    announce: (text) => announced.push(text),
    settings: {
      source,
      text: TEXT,
      editable: ["title", "note", "points"],
      editLimit,
    },
  });
  const stop = edit.watch();
  const rowOf = (id: string): GridRow =>
    rows.getState().rows.find((row) => row.id === id) as GridRow;
  query.setOpenRow("a");
  edit.start("a");
  return { edit, query, rows, panel, calls, announced, rowOf, stop };
}

describe("the row panel's edit", () => {
  test("which fields edit follows the grid's rule", async () => {
    const { edit } = await setup();
    const field = (key: string) => getField(DEF, key)!;
    expect(edit.getReadOnlyReason(field("title"))).toBeNull();
    expect(edit.getReadOnlyReason(field("owner"))).toBe(
      "Owner can't be edited.",
    );
    expect(edit.getReadOnlyReason(field("id"))).toBe("ID can't be edited.");
    expect(edit.getReadOnlyReason(field("points"))).toBe(
      "Points can't be edited here yet.",
    );
  });

  test("typing makes no draft until it is committed, and Save sends one request with expected on each edit", async () => {
    const { edit, calls, announced, rowOf, panel } = await setup();
    edit.type(rowOf("a"), "title", "Hello", rowOf("a").title ?? null);
    expect(edit.drafts.getSummary().changes).toBe(0);
    expect(edit.status.get().typing).toBe("title");
    expect(panel.get().holding).toBe(true);
    edit.type(rowOf("a"), "note", "A note", rowOf("a").note ?? null);
    expect(edit.drafts.getSummary().changes).toBe(1);
    expect(await edit.save()).toBe(true);
    expect(calls).toEqual([
      [
        { id: "a", field: "title", value: "Hello", expected: "Title a" },
        { id: "a", field: "note", value: "A note", expected: null },
      ],
    ]);
    expect(rowOf("a").title).toBe("Hello");
    expect(edit.status.get().key).toBeNull();
    expect(announced.at(-1)).toBe("Saved 2 changes.");
    expect(panel.get().holding).toBe(false);
  });

  test("one saved field is counted in the singular", async () => {
    const { edit, announced, rowOf } = await setup();
    edit.type(rowOf("a"), "title", "One", rowOf("a").title ?? null);
    await edit.save();
    expect(announced.at(-1)).toBe("Saved 1 change.");
  });

  test("Save with nothing changed or an invalid field says why and sends nothing", async () => {
    const { edit, calls, announced, rowOf } = await setup();
    expect(await edit.save()).toBe(false);
    expect(announced.at(-1)).toBe("Nothing has changed.");
    edit.type(rowOf("a"), "title", "", rowOf("a").title ?? null);
    edit.commitTyping();
    expect(edit.drafts.getDraft("a", "title")?.type).toBe("invalid");
    expect(await edit.save()).toBe(false);
    expect(announced.at(-1)).toBe("Fix the marked field before saving.");
    expect(calls).toEqual([]);
  });

  test("Escape in a field drops only that field's typing", async () => {
    const { edit, rowOf } = await setup();
    edit.type(rowOf("a"), "title", "Typed", rowOf("a").title ?? null);
    expect(edit.cancelField("note")).toBe(false);
    expect(edit.cancelField("title")).toBe(true);
    expect(edit.readText(rowOf("a"), "title")).toBe("Title a");
    expect(edit.drafts.getSummary().changes).toBe(0);
  });

  test("a conflict shows the current value, and Keep mine then Save writes over it", async () => {
    let first = true;
    const { edit, rowOf, calls } = await setup(async (edits) => {
      if (first) {
        first = false;
        return {
          saved: false,
          failures: [
            {
              id: "a",
              field: "title",
              code: "conflict",
              params: {},
              current: "Theirs",
            },
          ],
        };
      }
      return { saved: true, rows: [{ ...ROWS[0], title: edits[0].value }] };
    });
    edit.type(rowOf("a"), "title", "Mine", rowOf("a").title ?? null);
    expect(await edit.save()).toBe(false);
    expect(edit.drafts.getDraft("a", "title")?.type).toBe("conflict");
    expect(rowOf("a").title).toBe("Theirs");
    expect(edit.status.get().key).toBe("a");
    edit.keepMine(rowOf("a"), "title");
    expect(await edit.save()).toBe(true);
    expect(calls[1]).toEqual([
      { id: "a", field: "title", value: "Mine", expected: "Theirs" },
    ]);
  });

  test("Take theirs drops the draft", async () => {
    const { edit, rowOf } = await setup(async () => ({
      saved: false,
      failures: [
        { id: "a", field: "title", code: "conflict", params: {}, current: "T" },
      ],
    }));
    edit.type(rowOf("a"), "title", "Mine", rowOf("a").title ?? null);
    await edit.save();
    edit.takeTheirs(rowOf("a"), "title");
    expect(edit.drafts.getSummary().changes).toBe(0);
  });

  test("a refused field is said in the panel's words", async () => {
    const { edit, rowOf, announced } = await setup(async () => ({
      saved: false,
      failures: [{ id: "a", field: "title", code: "edit_refused", params: {} }],
    }));
    edit.type(rowOf("a"), "title", "Nope", rowOf("a").title ?? null);
    await edit.save();
    expect(edit.drafts.getDraft("a", "title")?.type).toBe("refused");
    expect(announced.at(-1)).toBe(
      "Nothing was saved. 1 field needs attention.",
    );
  });

  test("a failed request keeps the drafts and says so", async () => {
    const { edit, rowOf } = await setup(async () => {
      throw new Error("offline");
    });
    edit.type(rowOf("a"), "title", "Kept", rowOf("a").title ?? null);
    expect(await edit.save()).toBe(false);
    expect(edit.status.get().failure).toMatch(/^Nothing was saved\./);
    expect(edit.drafts.getDraft("a", "title")?.value).toBe("Kept");
  });

  test("leaving the row with drafts asks first; Keep editing stays and Discard goes", async () => {
    const { edit, panel, query, rowOf } = await setup();
    edit.type(rowOf("a"), "title", "Draft", rowOf("a").title ?? null);
    let left = 0;
    panel.leave(() => {
      left += 1;
      query.setOpenRow("b", "replace");
    });
    expect(left).toBe(0);
    expect(edit.status.get().prompt).not.toBeNull();
    await edit.answerPrompt("keep");
    expect(query.getOpenRow()).toBe("a");
    expect(edit.drafts.getSummary().changes).toBe(1);
    panel.leave(() => query.setOpenRow("b", "replace"));
    await edit.answerPrompt("discard");
    expect(query.getOpenRow()).toBe("b");
    expect(edit.drafts.getSummary().changes).toBe(0);
    expect(edit.status.get().key).toBeNull();
    expect(edit.status.get().discarded).toBeNull();
  });

  test("leaving with no drafts goes at once", async () => {
    const { panel, query } = await setup();
    panel.leave(() => query.setOpenRow("b", "replace"));
    expect(query.getOpenRow()).toBe("b");
  });

  test("Escape with no field typing asks before discarding, and leaves at once with nothing changed", async () => {
    const { edit, rowOf } = await setup();
    edit.requestCancel();
    expect(edit.status.get().key).toBeNull();
    edit.start("a");
    edit.type(rowOf("a"), "title", "Draft", rowOf("a").title ?? null);
    edit.requestCancel();
    expect(edit.status.get().prompt).not.toBeNull();
    expect(edit.status.get().key).toBe("a");
    await edit.answerPrompt("discard");
    expect(edit.status.get().key).toBeNull();
  });

  test("a navigation that moves the open row discards the drafts with a notice", async () => {
    const { edit, query, rowOf, announced } = await setup();
    edit.type(rowOf("a"), "title", "Draft", rowOf("a").title ?? null);
    edit.commitTyping();
    query.setOpenRow("c", "push");
    expect(edit.drafts.getSummary().changes).toBe(0);
    expect(edit.status.get()).toMatchObject({
      key: null,
      discarded: { changes: 1, key: "c" },
    });
    expect(announced.at(-1)).toBe("1 unsaved change was discarded.");
  });

  test("the grid's Edit mode turning on discards the panel's drafts", async () => {
    const { edit, query, rowOf, announced } = await setup();
    edit.type(rowOf("a"), "title", "One", rowOf("a").title ?? null);
    edit.type(rowOf("a"), "note", "Two", rowOf("a").note ?? null);
    query.setEdit(true);
    expect(edit.status.get().key).toBeNull();
    expect(announced.at(-1)).toBe("2 unsaved changes were discarded.");
  });

  test("a filter that stops matching the row keeps the drafts", async () => {
    const { edit, query, rowOf } = await setup();
    edit.type(rowOf("a"), "title", "Draft", rowOf("a").title ?? null);
    edit.commitTyping();
    query.dispatch({ type: "setSearch", value: "zzz" });
    expect(query.getQuery().search).toBe("zzz");
    expect(edit.drafts.getSummary().changes).toBe(1);
    expect(edit.status.get().key).toBe("a");
  });
  test("while a save is in flight a leave is held without a prompt, and a navigation is followed once the save settles", async () => {
    let answer: (result: SaveEditsResult) => void = () => undefined;
    const { edit, panel, query, rowOf, announced } = await setup(
      () => new Promise((resolve) => (answer = resolve)),
    );
    edit.type(rowOf("a"), "title", "Mine", rowOf("a").title ?? null);
    const saving = edit.save();
    let left = 0;
    panel.leave(() => (left += 1));
    expect(left).toBe(0);
    expect(edit.status.get().prompt).toBeNull();
    query.setOpenRow("b", "push");
    expect(edit.status.get().key).toBe("a");
    answer({
      saved: false,
      failures: [{ id: "a", field: "title", code: "edit_refused", params: {} }],
    });
    expect(await saving).toBe(false);
    expect(edit.status.get()).toMatchObject({
      key: null,
      discarded: { changes: 1, key: "b" },
    });
    expect(edit.drafts.getSummary().changes).toBe(0);
    expect(announced.at(-1)).toBe("1 unsaved change was discarded.");
  });

  test("text typed but not committed reads back as typed", async () => {
    const { edit, rowOf } = await setup();
    edit.type(rowOf("a"), "title", "Hello", rowOf("a").title ?? null);
    expect(edit.readText(rowOf("a"), "title")).toBe("Hello");
    expect(edit.readText(rowOf("b"), "title")).toBe("Title b");
  });

  test("an edit expects the value the field showed when typing began", async () => {
    const { edit, calls, rowOf } = await setup();
    edit.type(rowOf("a"), "title", "H", "Shown");
    edit.type(rowOf("a"), "title", "Hi", "Later");
    await edit.save();
    expect(calls[0]?.[0]).toMatchObject({ value: "Hi", expected: "Shown" });
  });

  test("Save says why when the changes pass the edit limit", async () => {
    const { edit, rowOf, calls } = await setup(undefined, 1);
    edit.type(rowOf("a"), "title", "One", rowOf("a").title ?? null);
    edit.type(rowOf("a"), "note", "Two", rowOf("a").note ?? null);
    edit.commitTyping();
    expect(edit.getUnavailableReason()).toMatch(/1/);
    expect(await edit.save()).toBe(false);
    expect(calls).toHaveLength(0);
  });
});
