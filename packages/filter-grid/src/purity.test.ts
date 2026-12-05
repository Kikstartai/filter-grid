import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, test } from "bun:test";

const root = join(import.meta.dir, "..");
const FORBIDDEN_IMPORT = /from "(react|react-dom|pg)[/"]/;

function listSources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return listSources(path);
    }
    return /\.test\.ts$/.test(entry.name) ? [] : [path];
  });
}

describe("core stays free of React and pg", () => {
  test("no source file imports React or pg", () => {
    const offenders = listSources(join(root, "src")).filter((path) =>
      FORBIDDEN_IMPORT.test(readFileSync(path, "utf8")),
    );
    expect(offenders).toEqual([]);
  });

  test("the package's one runtime dependency is the message formatter", () => {
    const manifest = JSON.parse(
      readFileSync(join(root, "package.json"), "utf8"),
    ) as Record<string, unknown>;
    expect(Object.keys(manifest.dependencies ?? {})).toEqual([
      "intl-messageformat",
    ]);
  });
});
