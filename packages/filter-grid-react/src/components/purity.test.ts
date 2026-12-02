import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, test } from "bun:test";

const QUERY_LAYER =
  /filter-grid-(provider|context|hooks|format)|url-state|@kikstart\/filter-grid\/(http|memory)|\b(useFilterGrid|useFilterGridActions|useQueryState|useAvailabilityContext|useAvailability|useAvailabilityState|useRowsState|useCountState|useTotalState|useFacetState|useLabelState|useFilterChips|useColumns|useGridLayout|createRowStore|createQueryStore|DataSource|DataSourceCapabilities|encodeQuery|decodeQuery|applyAction|listAvailability)\b/;
const JSX_TEXT = /[\w"}]>\s*[A-Za-z][A-Za-z ,.:…]{2,}\s*<\//;
const LITERAL_LABEL = /(aria-label|placeholder|title|alt)="[^"]+"/;

const BASE_DIRS = [
  import.meta.dir,
  join(import.meta.dir, "..", "edit", "components"),
];

function listSources(): string[] {
  return BASE_DIRS.flatMap((dir) =>
    readdirSync(dir)
      .filter(
        (name) => /\.tsx?$/.test(name) && !/\.(test|fixture)\./.test(name),
      )
      .map((name) => join(dir, name)),
  );
}

describe("the base components", () => {
  test("none imports a provider hook or names a query concept", () => {
    expect(
      listSources().filter((path) =>
        QUERY_LAYER.test(readFileSync(path, "utf8")),
      ),
    ).toEqual([]);
  });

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
