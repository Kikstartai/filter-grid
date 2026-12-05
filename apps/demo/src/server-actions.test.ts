import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { expect, test } from "bun:test";

const ROOT = join(import.meta.dir, "../../..");
const SCANNED = ["apps", "packages"];
const SKIPPED = new Set([
  "node_modules",
  ".next",
  ".turbo",
  "dist",
  "coverage",
  "playwright-report",
  "test-results",
]);
const SOURCE = /\.(ts|tsx|js|jsx|mjs)$/;
const DIRECTIVE = /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*["']use server["']/;
const NAME = String.raw`[A-Za-z_$][\w$]*`;
const EXPORTED = new RegExp(
  String.raw`export\s+(?:default\s+)?(?:async\s+)?(?:function\s*\*?\s*|const\s+|let\s+|var\s+)(${NAME})`,
  "g",
);
const EXPORT_LIST = /export\s*\{([^}]*)\}/g;
const INLINE = new RegExp(
  String.raw`(?:function\s*\*?\s*(${NAME})|(${NAME})\s*=\s*async)[^{]*\{\s*["']use server["']`,
  "g",
);
const READ_NAME =
  /^(list|get|search|resolve|load|read|fetch|find|count|query|select)[A-Z_]/;
const RULE =
  'A read is a server render or a GET route handler, never a server action; a "use server" function only changes data.';

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (SKIPPED.has(entry.name)) {
      return [];
    }
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return listSourceFiles(path);
    }
    return SOURCE.test(entry.name) ? [path] : [];
  });
}

function listListedNames(source: string): string[] {
  return [...source.matchAll(EXPORT_LIST)].flatMap((match) =>
    match[1]
      .split(",")
      .map((item) => item.trim().split(/\s+as\s+/))
      .flatMap((names) => names)
      .filter((name) => name.length > 0),
  );
}

function listServerFunctionNames(source: string): string[] {
  if (!source.includes("use server")) {
    return [];
  }
  const inline = [...source.matchAll(INLINE)].map(
    (match) => match[1] ?? match[2],
  );
  if (!DIRECTIVE.test(source)) {
    return inline;
  }
  return [
    ...inline,
    ...[...source.matchAll(EXPORTED)].map((match) => match[1]),
    ...listListedNames(source),
  ];
}

test("no server action file exports a read", () => {
  const offences = SCANNED.flatMap((dir) => listSourceFiles(join(ROOT, dir)))
    .map((path) => ({ path, source: readFileSync(path, "utf8") }))
    .flatMap(({ path, source }) =>
      [...new Set(listServerFunctionNames(source))]
        .filter((name) => READ_NAME.test(name))
        .map(
          (name) => `${relative(ROOT, path).replaceAll("\\", "/")}: ${name}`,
        ),
    );
  expect(offences, `${RULE} These server functions read:`).toEqual([]);
});
