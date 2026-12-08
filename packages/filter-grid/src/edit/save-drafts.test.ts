import { describe, expect, test } from "bun:test";

import { getField } from "../model/grid-def.ts";
import { createMemoryDataSource } from "../model/memory-source.fixture.ts";
import { defaultQuery } from "../model/query-actions.ts";
import { createQueryStore } from "../model/query-store.ts";
import { createRowStore } from "../model/row-store.ts";
import type { CellEdit, SaveEditsResult } from "../model/edits.ts";
import { createDraftStore } from "./draft-store.ts";
import { saveDrafts } from "./save-drafts.ts";
import { DEF, ROWS } from "./session/edit-session.fixture.ts";

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function setup(save?: (edits: CellEdit[]) => Promise<SaveEditsResult>) {
  const memory = createMemoryDataSource(DEF, ROWS, {
    editable: ["title", "note"],
  });
  const calls: CellEdit[][] = [];
  const source = {
    ...memory,
    saveEdits: (edits: CellEdit[]) => {
      calls.push(edits);
      return save ? save(edits) : memory.saveEdits(edits);
    },
  };
  const query = createQueryStore(DEF, source.capabilities, defaultQuery(DEF));
  const rows = createRowStore(query, source, 50);
  rows.subscribe(() => undefined);
  await settle();
  const drafts = createDraftStore((key) => getField(DEF, key));
  let reloads = 0;
  const run = () =>
    saveDrafts({
      def: DEF,
      source,
      rows,
      drafts,
      reloadSummaries: () => {
        reloads += 1;
      },
    });
  return { drafts, rows, calls, run, reloads: () => reloads };
}

describe("saveDrafts", () => {
  test("saves every draft in one request, patches the rows and reloads the summaries", async () => {
    const { drafts, rows, calls, run, reloads } = await setup();
    drafts.setValue({ id: "a", field: "title" }, "New a", "Title a");
    drafts.setValue({ id: "a", field: "note" }, "Hi", null);
    const outcome = await run();
    expect(outcome).toEqual({ type: "saved", count: 2 });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual([
      { id: "a", field: "title", value: "New a", expected: "Title a" },
      { id: "a", field: "note", value: "Hi", expected: null },
    ]);
    expect(drafts.getSummary().changes).toBe(0);
    expect(rows.getState().rows.find((row) => row.id === "a")?.title).toBe(
      "New a",
    );
    expect(reloads()).toBe(1);
  });

  test("a conflict marks the draft and patches the value the row now holds", async () => {
    const { drafts, rows, run, reloads } = await setup(async () => ({
      saved: false,
      failures: [
        {
          id: "b",
          field: "title",
          code: "conflict",
          params: {},
          current: "Theirs",
        },
      ],
    }));
    drafts.setValue({ id: "b", field: "title" }, "Mine", "Title b");
    const outcome = await run();
    expect(outcome.type).toBe("refused");
    const draft = drafts.getDraft("b", "title");
    expect(draft?.type).toBe("conflict");
    expect(draft?.current).toBe("Theirs");
    expect(draft?.value).toBe("Mine");
    expect(rows.getState().rows.find((row) => row.id === "b")?.title).toBe(
      "Theirs",
    );
    expect(reloads()).toBe(0);
  });

  test("a refusal marks the draft refused and writes nothing", async () => {
    const { drafts, run } = await setup(async () => ({
      saved: false,
      failures: [{ id: "a", field: "title", code: "edit_refused", params: {} }],
    }));
    drafts.setValue({ id: "a", field: "title" }, "No", "Title a");
    const outcome = await run();
    expect(outcome).toEqual({
      type: "refused",
      failures: [{ id: "a", field: "title", code: "edit_refused", params: {} }],
    });
    expect(drafts.getDraft("a", "title")?.type).toBe("refused");
  });

  test("a failed request keeps the drafts and answers the problem", async () => {
    const { drafts, run, reloads } = await setup(async () => {
      throw new Error("offline");
    });
    drafts.setValue({ id: "a", field: "title" }, "Kept", "Title a");
    const outcome = await run();
    expect(outcome.type).toBe("failed");
    expect(drafts.getDraft("a", "title")?.value).toBe("Kept");
    expect(reloads()).toBe(0);
  });
});
