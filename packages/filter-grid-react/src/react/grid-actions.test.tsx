import { describe, expect, test } from "bun:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  CSV_BOM,
  SourceError,
  type BaseGridDef,
  type DataSource,
  type GridRow,
  toGridFunctions,
} from "@kikstart/filter-grid";
import { createMemorySource } from "@kikstart/filter-grid/memory";

import { NO_PERSISTENCE } from "../components/column-state.ts";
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
import { StaticFilterGridProvider } from "./filter-grid-provider.tsx";

const DEF: BaseGridDef = {
  id: "stages",
  defaultSort: [{ field: "position", direction: "asc" }],
  reorderField: "position",
  filters: ["name", "category"],
  fields: [
    { key: "id", label: "ID", type: "id", hidden: true },
    { key: "name", label: "Name", type: "text", sortable: true },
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
  source: DataSource,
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
    <StaticFilterGridProvider
      def={DEF}
      server={toGridFunctions(source)}
      scope={{ filters: [] }}
      queryString={queryString}
      columnPersistence={NO_PERSISTENCE}
    >
      <Capture />
      {child}
    </StaticFilterGridProvider>,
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
    const source: DataSource = {
      ...createMemorySource(DEF, listRows()),
      reorderRow: async () => {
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
    const source: DataSource = {
      ...memory,
      reorderRow: async (next) => {
        seen.push(`start ${next.id}`);
        const changed = await memory.reorderRow(next);
        seen.push(`end ${next.id}`);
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
      <StaticFilterGridProvider
        def={def}
        rows={listRows()}
        queryString={queryString}
        columnPersistence={NO_PERSISTENCE}
      >
        <Readout />
      </StaticFilterGridProvider>,
    );
    return seen[0];
  }

  test("a def with no reorder column has no reorder at all", () => {
    expect(read("", { ...DEF, reorderField: undefined })).toBeNull();
  });

  test("manual order is ready before a row is loaded, and any other sort switches it", () => {
    expect(read("")).toEqual({ mode: "ready", reason: null });
    expect(read("sort=name.asc")).toEqual({ mode: "switch", reason: null });
    expect(read("sort=position.desc")).toEqual({
      mode: "switch",
      reason: null,
    });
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
      <StaticFilterGridProvider
        def={DEF}
        rows={listRows()}
        scope={{
          filters: [{ field: "category", op: "any_of", values: ["a"] }],
        }}
        queryString="sort=name.asc"
        columnPersistence={NO_PERSISTENCE}
      >
        <Prepare />
        <Readout />
      </StaticFilterGridProvider>,
    );
    return seen[0];
  }

  test("nothing, then the ids", () => {
    expect(read(() => undefined)).toEqual({ type: "none" });
    expect(
      read((state) =>
        state.selection.set({ ids: ["one"], allMatching: false, key: 0 }),
      ),
    ).toEqual({ type: "rows", ids: ["one"] });
  });

  test("everything matching is the user's query and the scope, never the ids", () => {
    const selection = read((state) =>
      state.selection.set({ ids: ["one", "three"], allMatching: true, key: 0 }),
    );
    expect(selection).toMatchObject({
      type: "matching",
      scope: { filters: [{ field: "category", op: "any_of", values: ["a"] }] },
      capped: false,
    });
    expect(selection.type === "matching" && selection.query.sort).toEqual([
      { field: "name", direction: "asc" },
    ]);
    expect(selection.type === "matching" && selection.query.filters).toEqual(
      [],
    );
    expect("ids" in selection).toBe(false);
  });

  test("clearSelection empties it and tells the grid to clear", () => {
    const { actions, state } = mount(createMemorySource(DEF, listRows()));
    state.selection.set({ ids: ["one"], allMatching: true, key: 4 });
    actions.clearSelection();
    expect(state.selection.get()).toEqual({
      ids: [],
      allMatching: false,
      key: 5,
    });
  });
});

describe("fetchExport", () => {
  test("is the current query, in the columns asked for, never the reorder column", async () => {
    const { actions } = mount(
      createMemorySource(DEF, listRows()),
      "f.category.any_of=a&sort=position.desc",
    );
    expect(await actions.fetchExport(["name", "position"])).toBe(
      `${CSV_BOM}"Name"\r\n"three"\r\n"one"\r\n`,
    );
  });
});
