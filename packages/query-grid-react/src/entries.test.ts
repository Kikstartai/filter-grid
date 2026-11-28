import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import { describe, expect, test } from "bun:test";

const src = import.meta.dir;
const STATIC_IMPORT = /(?:from|import)\s+"([^"]+)"/g;
const ANY_IMPORT = /(?:from|import)\s*\(?\s*"([^"]+)"/g;
const READ_ENTRIES = ["index.ts", "components/index.ts", "ui/index.ts"];
const CORE_EDIT = "@kikstart/query-grid/edit";

interface Reached {
  files: string[];
  packages: string[];
}

function name(path: string): string {
  return relative(src, path).replaceAll("\\", "/");
}

function listReached(entry: string, pattern: RegExp): Reached {
  const files = new Set<string>();
  const packages = new Set<string>();
  const walk = (path: string) => {
    if (files.has(path) || !existsSync(path)) {
      return;
    }
    files.add(path);
    for (const match of readFileSync(path, "utf8").matchAll(pattern)) {
      if (match[1].startsWith(".")) {
        walk(resolve(dirname(path), match[1]));
      } else {
        packages.add(match[1]);
      }
    }
  };
  walk(join(src, entry));
  return { files: [...files].map(name), packages: [...packages] };
}

describe("entry points", () => {
  test("no read entry point reaches an edit module, statically or by a dynamic import", () => {
    for (const entry of READ_ENTRIES) {
      const reached = listReached(entry, ANY_IMPORT);
      expect(reached.files.length).toBeGreaterThan(1);
      expect(reached.files.filter((file) => file.startsWith("edit/"))).toEqual(
        [],
      );
      expect(reached.packages).not.toContain(CORE_EDIT);
    }
  });

  test("the edit entry loads the editors, the keys and the draft store only by a dynamic import", () => {
    const eager = listReached("edit/index.ts", STATIC_IMPORT);
    expect(eager.files).toContain("edit/editable-data-grid.tsx");
    expect(eager.files).not.toContain("edit/edit-session.tsx");
    expect(eager.files).not.toContain("edit/edit-controller.ts");
    expect(eager.files).not.toContain("edit/cell-editor.ts");
    expect(
      eager.files.filter((file) => file.startsWith("edit/components/")),
    ).toEqual([]);
    expect(eager.packages).not.toContain(CORE_EDIT);
    const all = listReached("edit/index.ts", ANY_IMPORT);
    expect(all.files).toContain("edit/edit-session.tsx");
    expect(all.files).toContain("edit/edit-controller.ts");
    expect(all.packages).toContain(CORE_EDIT);
  });

  test("the package exports the edit entry", () => {
    const manifest = JSON.parse(
      readFileSync(join(src, "..", "package.json"), "utf8"),
    ) as { exports: Record<string, unknown> };
    expect(Object.keys(manifest.exports)).toEqual([
      ".",
      "./components",
      "./ui",
      "./edit",
      "./styles.css",
    ]);
  });
});
