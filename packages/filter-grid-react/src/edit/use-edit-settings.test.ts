import { describe, expect, test } from "bun:test";

import { noteId } from "./use-edit-settings.ts";

describe("note ids", () => {
  test("different parts never make the same id, and every id is a plain token", () => {
    const ids = [
      noteId("g", "cell", "a-b", "c"),
      noteId("g", "cell", "a", "b-c"),
      noteId("g", "cell", "a_b", "c"),
      noteId("g", "cell", "a b", "c"),
      noteId("g", "cell", "locked", "status"),
      noteId("g", "locked", "status"),
      noteId("g", "cell", "changed", ""),
      noteId("g", "changed"),
      noteId("g-cell", "changed"),
    ];
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[\w-]+$/);
    }
  });
});
