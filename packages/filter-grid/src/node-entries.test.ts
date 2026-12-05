import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "bun:test";

const root = join(import.meta.dir, "..");
const manifest = JSON.parse(
  readFileSync(join(root, "package.json"), "utf8"),
) as { exports: Record<string, unknown> };
const ENTRIES = Object.keys(manifest.exports).filter(
  (entry) => !entry.endsWith(".json"),
);

// The built entries load in plain Node ESM, as a server render or a route handler would import them.
test.each(ENTRIES)("the built %s entry loads in Node", (entry) => {
  const specifier = `@kikstart/filter-grid${entry.slice(1)}`;
  const run = Bun.spawnSync(
    [
      "node",
      "--input-type=module",
      "-e",
      `const entry = await import(${JSON.stringify(specifier)}); console.log(Object.keys(entry).length);`,
    ],
    { cwd: root, stdout: "pipe", stderr: "pipe" },
  );
  expect(run.stderr.toString()).toBe("");
  expect(Number(run.stdout.toString())).toBeGreaterThan(0);
});
