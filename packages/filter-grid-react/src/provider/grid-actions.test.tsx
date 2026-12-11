import { createStillUrl } from "../ui/grid.fixture.tsx";
import { readGridQuery, NO_STORAGE } from "@kikstart/filter-grid";
import { describe, expect, test } from "bun:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  SourceError,
  type BaseGridDef,
  type ExportInput,
  type GridFunctions,
  type GridRow,
} from "@kikstart/filter-grid";
import { createMemorySource } from "@kikstart/filter-grid/memory";

import {
  useFilterGridActions,
  useFilterGridState,
  type FilterGridActions,
  type FilterGridState,
} from "./filter-grid-context.tsx";
import {
  useReorderAvailability,
  useRowSelection,
  type ReorderAvailability,
  type RowSelection,
} from "./filter-grid-hooks.ts";
import { FilterGridProvider } from "./filter-grid-provider.tsx";

const DEF: BaseGridDef = {
  id: "stages",
  defaultSort: [{ field: "position", direction: "asc" }],
  reorderField: "position",
  filters: ["name", "category"],
  sorts: ["name"],
  groups: ["category"],
  fields: [
    { key: "id", label: "ID", type: "text", hidden: true },
    { key: "name", label: "Name", type: "text" },
    {
      key: "category",
      label: "Category",
      type: "enum",
      options: [
        { value: "a", label: "A" },
        { value: "b", label: "B" },
      ],
    },
  ],
};

function listRows(): GridRow[] {
  return ["one", "two", "three", "four"].map((name, at) => ({
    id: name,
    name,
    position: at + 1,
    category: at % 2 === 0 ? "a" : "b",
  }));
}

interface Mounted {
  actions: FilterGridActions;
  state: FilterGridState;
}

function mount(
  functions: GridFunctions,
  queryString = "",
  child: ReactElement | null = null,
): Mounted & { html: string } {
  const captured: Mounted[] = [];
  function Capture() {
    captured.push({
      actions: useFilterGridActions(),
      state: useFilterGridState(),
    });
    return null;
  }
  const html = renderToStaticMarkup(
    <FilterGridProvider
      url={createStillUrl()}
      storage={NO_STORAGE}
      def={DEF}
      server={functions}
      scope={{ filters: [] }}
      initialState={{ query: readGridQuery(DEF, queryString) }}
    >
      <Capture />
      {child}
    </FilterGridProvider>,
  );
  return { ...captured[0], html };
}

async function loadRows(state: FilterGridState): Promise<void> {
  state.rows.subscribe(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 0));
}

const names = (state: FilterGridState) =>
  state.rows.getState().rows.map((row) => row.name);

describe("reorderRow", () => {
  const move = { id: "four", index: 1, after: "one", before: "two" };

  test("moves the row at once, saves it and takes the one value the source wrote", async () => {
    const { actions, state } = mount(createMemorySource(DEF, listRows()));
    await loadRows(state);
    const saving = actions.reorderRow(move);
    expect(names(state)).toEqual(["one", "four", "two", "three"]);
    await saving;
    expect(state.rows.getState().rows.map((row) => row.position)).toEqual([
      1, 1.5, 2, 3,
    ]);
  });

  test("a save that fails reloads the rows and rejects with the source's code", async () => {
    const source: GridFunctions = {
      ...createMemorySource(DEF, listRows()),
      moveRow: async () => {
        throw new SourceError("order_locked");
      },
    };
    const { actions, state } = mount(source);
    await loadRows(state);
    await expect(actions.reorderRow(move)).rejects.toMatchObject({
      code: "order_locked",
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(names(state)).toEqual(["one", "two", "three", "four"]);
  });

  test("two quick moves are saved in the order they were made", async () => {
    const seen: string[] = [];
    const memory = createMemorySource(DEF, listRows());
    const source: GridFunctions = {
      ...memory,
      moveRow: async (intent) => {
        seen.push(`start ${intent.key}`);
        const changed = await memory.moveRow(intent);
        seen.push(`end ${intent.key}`);
        return changed;
      },
    };
    const { actions, state } = mount(source);
    await loadRows(state);
    await Promise.all([
      actions.reorderRow(move),
      actions.reorderRow({ id: "three", index: 0, after: null, before: "one" }),
    ]);
    expect(seen).toEqual([
      "start four",
      "end four",
      "start three",
      "end three",
    ]);
    expect(names(state)).toEqual(["three", "one", "four", "two"]);
  });

  test("a row that is not loaded is no move", async () => {
    const { actions, state } = mount(createMemorySource(DEF, listRows()));
    await loadRows(state);
    await actions.reorderRow({ ...move, id: "nope" });
    expect(names(state)).toEqual(["one", "two", "three", "four"]);
  });
});

describe("the reorder availability", () => {
  function read(queryString: string, def = DEF): ReorderAvailability | null {
    const seen: (ReorderAvailability | null)[] = [];
    function Readout() {
      seen.push(useReorderAvailability());
      return null;
    }
    renderToStaticMarkup(
      <FilterGridProvider
        url={createStillUrl()}
        storage={NO_STORAGE}
        def={def}
        rows={listRows()}
        initialState={{ query: readGridQuery(def, queryString) }}
      >
        <Readout />
      </FilterGridProvider>,
    );
    return seen[0];
  }

  test("a def with no reorder column has no reorder at all", () => {
    expect(read("", { ...DEF, reorderField: undefined })).toBeNull();
  });

  test("a grouped list is unavailable with the reason, in the messages' words", () => {
    expect(read("group=category")).toEqual({
      mode: "unavailable",
      reason: "Clear the grouping to reorder.",
    });
  });
});

describe("the selection a host reads", () => {
  function read(prepare: (state: FilterGridState) => void): RowSelection {
    const seen: RowSelection[] = [];
    function Prepare() {
      prepare(useFilterGridState());
      return null;
    }
    function Readout() {
      seen.push(useRowSelection());
      return null;
    }
    renderToStaticMarkup(
      <FilterGridProvider
        url={createStillUrl()}
        storage={NO_STORAGE}
        def={DEF}
        rows={listRows()}
        scope={{
          filters: [{ field: "category", op: "in", values: ["a"] }],
        }}
        initialState={{ query: readGridQuery(DEF, "sort=name.asc") }}
      >
        <Prepare />
        <Readout />
      </FilterGridProvider>,
    );
    return seen[0];
  }

  test("everything matching is the user's query and the scope, never the ids", () => {
    const selection = read((state) =>
      state.selection.selectMatching(["one", "three"]),
    );
    expect(selection).toMatchObject({
      type: "matching",
      scope: { filters: [{ field: "category", op: "in", values: ["a"] }] },
    });
    expect(selection.type === "matching" && selection.query.sort).toEqual([
      { field: "name", direction: "asc" },
    ]);
    expect(selection.type === "matching" && selection.query.filters).toEqual(
      [],
    );
    expect("ids" in selection).toBe(false);
  });
});

describe("exportRows", () => {
  test("hands the application's export the current query, the columns and the file name", async () => {
    const inputs: ExportInput[] = [];
    const { actions } = mount(
      {
        ...createMemorySource(DEF, listRows()),
        export: async (input) => {
          inputs.push(input);
        },
      },
      "f.category.in=a&sort=position.desc",
    );
    await actions.exportRows(["name"], "rows.csv");
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).toMatchObject({
      columns: ["name"],
      fileName: "rows.csv",
      filters: [{ field: "category", op: "in", values: ["a"] }],
      sort: [{ field: "position", direction: "desc" }],
    });
  });

  test("rejects with the application's refusal", async () => {
    const { actions } = mount({
      ...createMemorySource(DEF, listRows()),
      export: async () => ({
        code: "export_too_large",
        params: { limit: 5 },
      }),
    });
    await expect(
      actions.exportRows(["name"], "rows.csv"),
    ).rejects.toMatchObject({
      code: "export_too_large",
      params: { limit: 5 },
    });
  });
});

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("outside row changes", () => {
  test("refresh shows a row written elsewhere, patchRows replaces one in place and removeRows drops one, each with a fixed request count", async () => {
    const memory = createMemorySource(DEF, listRows());
    let pages = 0;
    let counts = 0;
    const { actions, state } = mount({
      ...memory,
      getRows: async (request, signal) => {
        if (request.limit > 0) {
          pages += 1;
        }
        if (request.includeCount) {
          counts += 1;
        }
        return memory.getRows(request, signal);
      },
    });
    state.count.subscribe(() => undefined);
    await loadRows(state);
    await flush();
    const read = { pages, counts };

    await memory.writeRows([
      { id: "five", name: "five", position: 5, category: "a" },
    ]);
    actions.refresh();
    await flush();
    expect(names(state)).toEqual(["one", "two", "three", "four", "five"]);
    expect(state.count.getState().result).toBe(5);
    expect({ pages, counts }).toEqual({
      pages: read.pages + 1,
      counts: read.counts + 1,
    });

    const saved = await memory.writeRows([
      { id: "two", name: "second", position: 2, category: "b" },
    ]);
    actions.patchRows(saved);
    expect(names(state)).toEqual(["one", "second", "three", "four", "five"]);
    await flush();

    await memory.deleteRows(["three"]);
    actions.removeRows(["three"]);
    expect(names(state)).toEqual(["one", "second", "four", "five"]);
    await flush();
    expect(state.count.getState().result).toBe(4);
    expect({ pages, counts }).toEqual({
      pages: read.pages + 1,
      counts: read.counts + 3,
    });
  });
});
