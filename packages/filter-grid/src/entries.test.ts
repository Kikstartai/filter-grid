import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import { describe, expect, test } from "bun:test";

const src = import.meta.dir;
const IMPORT = /(?:from|import)\s*\(?\s*"(\.{1,2}\/[^"]+)"/g;
const READ_ENTRIES = ["index.ts", "memory.ts"];

function isEditModule(path: string): boolean {
  const name = relative(src, path).replaceAll("\\", "/");
  return name === "edit.ts" || name.startsWith("edit/");
}

function listReached(entry: string): string[] {
  const seen = new Set<string>();
  const walk = (path: string) => {
    if (seen.has(path) || !existsSync(path)) {
      return;
    }
    seen.add(path);
    for (const match of readFileSync(path, "utf8").matchAll(IMPORT)) {
      walk(resolve(dirname(path), match[1]));
    }
  };
  walk(join(src, entry));
  return [...seen];
}

describe("entry points", () => {
  test("no read entry point reaches an edit module", () => {
    for (const entry of READ_ENTRIES) {
      const reached = listReached(entry);
      expect(reached.length).toBeGreaterThan(1);
      expect(reached.filter(isEditModule)).toEqual([]);
    }
  });

  test("the edit entry reaches the draft store, the check and the parser", () => {
    const reached = listReached("edit.ts").map((path) =>
      relative(src, path).replaceAll("\\", "/"),
    );
    expect(reached).toContain("edit/draft-store.ts");
    expect(reached).toContain("edit/cell-text.ts");
    expect(reached).toContain("model/cell-validate.ts");
    expect(reached).toContain("edit/save-drafts.ts");
    expect(reached).toContain("edit/row-edit.ts");
  });

  test("the package exports the edit, messages and ui entries", () => {
    const manifest = JSON.parse(
      readFileSync(join(src, "..", "package.json"), "utf8"),
    ) as { exports: Record<string, unknown> };
    expect(Object.keys(manifest.exports)).toEqual([
      ".",
      "./memory",
      "./edit",
      "./messages",
      "./messages/en.json",
      "./ui",
    ]);
  });
});

describe("the core index", () => {
  test("offers the request rules a server source shares with the memory source, and no query plan", async () => {
    const core: Record<string, unknown> = await import("./index.ts");
    for (const name of [
      "normalizeOptionRequest",
      "normalizeLaneRequest",
      "getRequestedRowKey",
      "selectOptions",
      "searchParamsToRowsQuery",
      "searchParamsToLanesQuery",
      "PAGE_LIMIT_MAX",
      "GROUP_LIMIT",
      "GROUP_KEEP_ORDER",
      "listOrderKeys",
      "validateRead",
      "isCursorValue",
      "toWireRows",
    ]) {
      expect(core[name]).toBeDefined();
    }
    for (const name of [
      "buildQueryCondition",
      "buildRowsQuery",
      "buildRowQuery",
      "toPageResult",
      "toLanesAnswer",
      "toGroupsResult",
      "createConditionTest",
      "encodeCursor",
      "decodeCursor",
      "toNextCursor",
    ]) {
      expect(core[name]).toBeUndefined();
    }
  });

  test("offers the CSV helpers for an application's export, and keeps the client grid's export internals to itself", async () => {
    const core: Record<string, unknown> = await import("./index.ts");
    for (const name of [
      "encodeCsv",
      "encodeCsvHeader",
      "encodeCsvRows",
      "encodeCsvRow",
      "encodeCsvCell",
      "listExportFields",
      "CSV_TYPE",
      "CSV_BOM",
      "saveTextFile",
    ]) {
      expect(core[name]).toBeDefined();
    }
    for (const name of [
      "buildExportQuery",
      "validateExportCount",
      "EXPORT_CEILING",
      "encodeMemoryExport",
    ]) {
      expect(core[name]).toBeUndefined();
    }
  });
});
