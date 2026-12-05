import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, test } from "bun:test";

const JSX_TEXT = /[\w"}]>\s*[A-Za-z][A-Za-z ,.:…]{2,}\s*<\//;
const LITERAL_LABEL = /(aria-label|placeholder|title|alt)="[^"]+"/;

const COMPONENT_DIRS = [
  import.meta.dir,
  join(import.meta.dir, "..", "edit"),
  join(import.meta.dir, "..", "edit", "components"),
  join(import.meta.dir, "..", "edit", "session"),
];

function listSources(): string[] {
  return COMPONENT_DIRS.flatMap((dir) =>
    readdirSync(dir)
      .filter(
        (name) => /\.tsx?$/.test(name) && !/\.(test|fixture)\./.test(name),
      )
      .map((name) => join(dir, name)),
  );
}

describe("the components", () => {
  test("none holds an English literal outside the default messages", () => {
    const offenders = listSources()
      .filter((path) => !path.endsWith("messages.tsx"))
      .flatMap((path) =>
        readFileSync(path, "utf8")
          .split("\n")
          .filter((line) => JSX_TEXT.test(line) || LITERAL_LABEL.test(line))
          .map((line) => `${path}: ${line.trim()}`),
      );
    expect(offenders).toEqual([]);
  });
});
