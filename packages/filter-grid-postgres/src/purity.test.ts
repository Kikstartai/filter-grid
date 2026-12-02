import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, test } from "bun:test";

const root = join(import.meta.dir, "..");
const FORBIDDEN_IMPORT = /from "(react|react-dom|pg|@ui-sdk)[/"]/;
const CONTRACT_COPY =
  /export (function|const|interface|type) (decodeQuery|encodeQuery|validateQueryValues|QueryState|BaseFieldDef|PageResult|CountResult|getIndex|IndexDef)\b/;

function listSources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return listSources(path);
    }
    return /\.test\.ts$/.test(entry.name) ? [] : [path];
  });
}

describe("the server package", () => {
  const sources = listSources(join(root, "src"));

  test("no source file imports React or UI SDK, and only the ./pg entry imports pg", () => {
    expect(
      sources.filter(
        (path) =>
          !path.endsWith("pg.ts") &&
          FORBIDDEN_IMPORT.test(readFileSync(path, "utf8")),
      ),
    ).toEqual([]);
    expect(readFileSync(join(root, "src", "pg.ts"), "utf8")).not.toMatch(
      /from "(react|react-dom|@ui-sdk)[/"]/,
    );
    expect(readFileSync(join(root, "src", "index.ts"), "utf8")).not.toContain(
      "./pg.ts",
    );
  });

  test("pg is an optional peer, never a dependency", () => {
    const manifest = JSON.parse(
      readFileSync(join(root, "package.json"), "utf8"),
    ) as {
      peerDependencies: Record<string, string>;
      exports: Record<string, unknown>;
    };
    expect(Object.keys(manifest.peerDependencies)).toEqual(["pg"]);
    expect(Object.keys(manifest.exports)).toEqual([".", "./pg"]);
  });

  test("it depends on core alone", () => {
    const manifest = JSON.parse(
      readFileSync(join(root, "package.json"), "utf8"),
    ) as { dependencies: Record<string, string> };
    expect(Object.keys(manifest.dependencies)).toEqual([
      "@kikstart/filter-grid",
    ]);
  });

  test("it holds no copy of the query contract", () => {
    expect(
      sources.filter((path) => CONTRACT_COPY.test(readFileSync(path, "utf8"))),
    ).toEqual([]);
  });
});
