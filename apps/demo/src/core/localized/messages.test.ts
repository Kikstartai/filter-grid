import { fileURLToPath } from "node:url";

import { expect, test } from "bun:test";

// The CLI reads its paths as globs, which take forward slashes on every platform.
function toGlob(url: string): string {
  return fileURLToPath(url).replaceAll("\\", "/");
}

const EN = toGlob(
  import.meta.resolve("@kikstart/filter-grid/messages/en.json"),
);
const AF = toGlob(new URL("./af.json", import.meta.url).href);

test("the Afrikaans messages have every English key, no other, and the same variables", () => {
  const run = Bun.spawnSync(
    [
      "bun",
      "x",
      "formatjs",
      "verify",
      "--source-locale",
      "en",
      "--missing-keys",
      "--extra-keys",
      "--structural-equality",
      EN,
      AF,
    ],
    { cwd: import.meta.dir, stdout: "pipe", stderr: "pipe" },
  );
  const output = `${run.stdout.toString()}${run.stderr.toString()}`.trim();
  expect({ exitCode: run.exitCode, output }).toEqual({
    exitCode: 0,
    output: "",
  });
});
