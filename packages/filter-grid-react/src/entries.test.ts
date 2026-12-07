import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import { describe, expect, test } from "bun:test";

const src = import.meta.dir;
const STATIC_IMPORT = /(?:from|import)\s+"([^"]+)"/g;
const ANY_IMPORT = /(?:from|import)\s*\(?\s*"([^"]+)"/g;
const TYPE_ONLY = /(?:import|export) type [^;]+;/g;
const READ_ENTRIES = ["index.ts", "ui/index.ts"];
const CORE_EDIT = "@kikstart/filter-grid/edit";
const CORE_ENTRIES = [
  "@kikstart/filter-grid",
  "@kikstart/filter-grid/memory",
  CORE_EDIT,
  "@kikstart/filter-grid/messages",
  "@kikstart/filter-grid/ui",
];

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
    for (const match of readFileSync(path, "utf8")
      .replace(TYPE_ONLY, "")
      .matchAll(pattern)) {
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

  test("the edit entry loads the session, the editors and core's edit entry only by a dynamic import", () => {
    const eager = listReached("edit/index.ts", STATIC_IMPORT);
    expect(eager.files).toContain("edit/editable-data-grid.tsx");
    expect(
      eager.files.filter(
        (file) =>
          file.startsWith("edit/session/") ||
          file.startsWith("edit/components/"),
      ),
    ).toEqual([]);
    expect(eager.packages).not.toContain(CORE_EDIT);
    const all = listReached("edit/index.ts", ANY_IMPORT);
    expect(all.files).toContain("edit/session/index.ts");
    expect(all.files).toContain("edit/session/edit-chrome.tsx");
    expect(all.packages).toContain(CORE_EDIT);
  });

  test("no entry point re-exports core, so each core symbol has one entry point", async () => {
    const core = new Set<string>();
    for (const entry of CORE_ENTRIES) {
      for (const key of Object.keys(await import(entry))) {
        core.add(key);
      }
    }
    for (const entry of [...READ_ENTRIES, "edit/index.ts"]) {
      expect(readFileSync(join(src, entry), "utf8")).not.toMatch(
        /export[^;]*from\s+"@kikstart\/filter-grid/,
      );
      const exported = Object.keys(await import(join(src, entry)));
      expect(exported.length).toBeGreaterThan(0);
      expect(exported.filter((key) => core.has(key))).toEqual([]);
    }
  });

  test("the package exports the root, ./ui, ./edit and the styles, and no ./components", () => {
    const manifest = JSON.parse(
      readFileSync(join(src, "..", "package.json"), "utf8"),
    ) as { exports: Record<string, unknown> };
    expect(Object.keys(manifest.exports)).toEqual([
      ".",
      "./ui",
      "./edit",
      "./styles.css",
    ]);
  });
});
