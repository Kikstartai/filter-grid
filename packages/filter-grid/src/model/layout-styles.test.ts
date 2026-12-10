import { afterEach, describe, expect, test } from "bun:test";
import fc from "fast-check";

import { defaultColumns, patchColumn } from "./column-state.ts";
import { TEST_GRID_DEF } from "./fields.fixture.ts";
import {
  clearPendingViews,
  columnVariable,
  FILTER_GRID_SCRIPT,
  fingerprintFields,
  gridVariable,
  listLayoutStyles,
  toColumnPrefix,
  toLayoutPrefix,
  viewVariable,
  type LayoutVariables,
} from "./layout-styles.ts";
import { FC_PARAMS, FC_TIMEOUT } from "./query.fixture.ts";
import { getDisplayUrlName } from "./url-state.ts";

const DEF = TEST_GRID_DEF;

type Stored = Record<string, string>;

interface Page {
  variables: LayoutVariables;
  removed: string[];
}

function installPage(stored: Stored, search: string): Page {
  const page: Page = { variables: {}, removed: [] };
  const keys = Object.keys(stored);
  const globals = globalThis as Record<string, unknown>;
  globals.localStorage = {
    get length() {
      return keys.length;
    },
    key: (index: number) => keys[index] ?? null,
    getItem: (key: string) => stored[key] ?? null,
  };
  globals.location = { search };
  globals.document = {
    documentElement: {
      style: {
        setProperty: (name: string, value: string) => {
          page.variables[name] = value;
        },
        removeProperty: (name: string) => {
          page.removed.push(name);
        },
      },
    },
  };
  return page;
}

afterEach(() => {
  const globals = globalThis as Record<string, unknown>;
  delete globals.localStorage;
  delete globals.location;
  delete globals.document;
});

function runScript(stored: Stored, search = ""): LayoutVariables {
  const page = installPage(stored, search);
  new Function(FILTER_GRID_SCRIPT)();
  return page.variables;
}

function storedStyles(variables: LayoutVariables): Stored {
  return { [`filter-grid:${DEF.id}:styles`]: JSON.stringify(variables) };
}

describe("the stored styles", () => {
  test("a resized column, a closed sidebar and a wide row panel become variables", () => {
    const columns = patchColumn(defaultColumns(DEF.fields), "name", {
      width: 333,
    });
    const styles = listLayoutStyles(DEF, {
      columns,
      sidebar: false,
      rowPanel: { width: null, expanded: true },
    });
    const prefix = toColumnPrefix(DEF);
    expect(styles[columnVariable(prefix, "name", "w")]).toBe("333px");
    expect(styles[gridVariable(toLayoutPrefix(DEF.id), "sidebar")]).toBe(
      "none",
    );
    expect(styles[gridVariable(toLayoutPrefix(DEF.id), "row-panel")]).toBe(
      "720px",
    );
  });

  test("a part the layout does not hold sets nothing", () => {
    expect(listLayoutStyles(DEF, {})).toEqual({});
  });

  test("the script paints every grid's stored styles and nothing else", () => {
    const styles = listLayoutStyles(DEF, { sidebar: false });
    expect(
      runScript({
        ...storedStyles(styles),
        "filter-grid:other:styles": JSON.stringify({
          "--fg-other--sidebar": "block",
        }),
        "filter-grid:things:views": JSON.stringify({ "--fg-x": "1" }),
        "filter-grid:broken:styles": "{",
        "filter-grid:evil:styles": JSON.stringify({
          color: "red",
          "--fg-n": 1,
        }),
      }),
    ).toEqual({ ...styles, "--fg-other--sidebar": "block" });
  });
});

describe("the def's fingerprint", () => {
  const columns = defaultColumns(DEF.fields);

  test("a def that gained or lost a field reads other column variables, so its stale styles never paint", () => {
    const gained = {
      ...DEF,
      fields: [...DEF.fields, { ...DEF.fields[0], key: "extra" }],
    };
    const lost = { ...DEF, fields: DEF.fields.slice(1) };
    const stale = runScript(storedStyles(listLayoutStyles(DEF, { columns })));
    for (const def of [gained, lost]) {
      const prefix = toColumnPrefix(def);
      for (const field of def.fields) {
        expect(stale[columnVariable(prefix, field.key, "w")]).toBeUndefined();
      }
      expect(stale[gridVariable(prefix, "cols")]).toBeUndefined();
    }
  });

  test("the same keys give the same fingerprint, and a reorder or a rename another", () => {
    const keys = DEF.fields.map((field) => ({ key: field.key }));
    expect(fingerprintFields(keys)).toBe(fingerprintFields([...keys]));
    expect(fingerprintFields([...keys].reverse())).not.toBe(
      fingerprintFields(keys),
    );
    expect(fingerprintFields([...keys, { key: "x" }])).not.toBe(
      fingerprintFields(keys),
    );
  });

  test(
    "column names are safe custom property names whatever the id and key",
    () => {
      fc.assert(
        fc.property(fc.string(), fc.string(), (id, key) => {
          const prefix = toColumnPrefix({ id, fields: [{ key, label: key }] });
          expect(columnVariable(prefix, key, "w")).toMatch(
            /^--fg-[a-zA-Z0-9_-]+$/,
          );
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});

describe("the view the address names, before the first paint", () => {
  const hidden = (
    prefix: string,
    display: "table" | "list" | "board",
    sort = false,
  ) => ({
    [viewVariable(prefix, display, "frame")]: "none",
    [viewVariable(prefix, display, "pending")]: "flex",
    [viewVariable(prefix, display, "switch")]: "hidden",
    ...(sort ? { [viewVariable(prefix, display, "sort")]: "none" } : {}),
  });

  test("every other view hides its frame and its switch and shows its placeholder, and a board link hides Sort too", () => {
    expect(runScript({}, "?layout=board")).toEqual({
      ...hidden("", "table", true),
      ...hidden("", "list", true),
    });
  });

  test("a prefixed grid's view is keyed by its prefix", () => {
    expect(runScript({}, `?q=x&${getDisplayUrlName("o.l")}=list`)).toEqual({
      ...hidden("o.l", "table"),
      ...hidden("o.l", "board"),
    });
  });

  test("no view, an unknown view or another key changes nothing", () => {
    expect(runScript({}, "")).toEqual({});
    expect(runScript({}, "?layout=grid")).toEqual({});
    expect(runScript({}, "?mylayout=board")).toEqual({});
  });

  test("the grid clears every view variable of its prefix", () => {
    const page = installPage({}, "");
    clearPendingViews("o");
    expect(page.removed).toHaveLength(12);
    expect(page.removed).toContain(viewVariable("o", "table", "sort"));
  });
});
