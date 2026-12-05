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

const HOOKS = `export async function resolve(specifier, context, next) {
  if (specifier.startsWith("@ui-sdk/")) {
    throw new Error("optional peer reached: " + specifier);
  }
  return next(specifier, context);
}`;
const WITHOUT_UI_SDK = `import { register } from "node:module"; register(${JSON.stringify(
  `data:text/javascript,${encodeURIComponent(HOOKS)}`,
)});`;

function loadInNode(specifier: string, withoutUiSdk: boolean) {
  const preload = withoutUiSdk
    ? ["--import", `data:text/javascript,${encodeURIComponent(WITHOUT_UI_SDK)}`]
    : [];
  return Bun.spawnSync(
    [
      "node",
      ...preload,
      "--input-type=module",
      "-e",
      `const entry = await import(${JSON.stringify(specifier)}); console.log(Object.keys(entry).length);`,
    ],
    { cwd: root, stdout: "pipe", stderr: "pipe" },
  );
}

// The built entries load in plain Node ESM, as a server render or a route handler would import them.
test.each(ENTRIES)("the built %s entry loads in Node", (entry) => {
  const run = loadInNode(`@kikstart/filter-grid${entry.slice(1)}`, false);
  expect(run.stderr.toString()).toBe("");
  expect(Number(run.stdout.toString())).toBeGreaterThan(0);
});

test.each(ENTRIES.filter((entry) => entry !== "./ui"))(
  "the built %s entry loads without the optional @ui-sdk/core peer",
  (entry) => {
    const run = loadInNode(`@kikstart/filter-grid${entry.slice(1)}`, true);
    expect(run.stderr.toString()).toBe("");
    expect(Number(run.stdout.toString())).toBeGreaterThan(0);
  },
);

test("the built ./ui entry is the one that needs @ui-sdk/core", () => {
  const run = loadInNode("@kikstart/filter-grid/ui", true);
  expect(run.stderr.toString()).toContain("optional peer reached");
});
