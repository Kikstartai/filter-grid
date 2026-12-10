import { createStillUrl } from "./grid.fixture.tsx";
import { NO_STORAGE, readGridQuery } from "@kikstart/filter-grid";
import { describe, expect, test } from "bun:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  type BaseGridDef,
  type DataSource,
  type FilterOp,
  type GridRow,
  type QueryScope,
  type QueryState,
} from "@kikstart/filter-grid";

import { FilterGridProvider } from "../provider/filter-grid-provider.tsx";
import { FieldFilter } from "./field-filter.tsx";
import { FilterPills } from "./filter-pills.tsx";
import { FilterSidebar, FilterSidebarLayout } from "./filter-sidebar.tsx";
import { patchSource, renderGrid } from "./grid.fixture.tsx";

const DEF: BaseGridDef = {
  id: "files",
  defaultSort: [{ field: "created_at", direction: "desc" }],
  fields: [
    { key: "id", label: "ID", type: "id" },
    { key: "name", label: "Name", type: "text" },
    { key: "size", label: "Size", type: "integer" },
    { key: "rate", label: "Rate", type: "decimal", nullable: true },
    { key: "starred", label: "Starred", type: "boolean" },
    { key: "due", label: "Due", type: "date", nullable: true },
    { key: "created_at", label: "Created", type: "datetime" },
    { key: "folder", label: "Folder", type: "text", nullable: true },
    {
      key: "tags",
      label: "Tags",
      type: "array",
      nullable: true,
      options: [
        { value: "red", label: "Red" },
        { value: "blue", label: "Blue" },
      ],
    },
    { key: "labels", label: "Labels", type: "array", nullable: true },
  ],
};

const ROWS: GridRow[] = [
  {
    id: "a",
    name: "Invoice",
    size: 5,
    rate: 1.5,
    starred: true,
    due: "2026-03-01",
    created_at: "2026-03-01T10:00:00.000000Z",
    folder: "inbox",
    tags: ["red", "blue"],
    labels: ["x"],
  },
];

function render(
  element: ReactElement,
  queryString = "",
  scope?: QueryScope,
  filters: string[] = DEF.fields.map((field) => field.key),
): string {
  const def = {
    ...DEF,
    filters: filters.map((field) => ({ field, shown: true })),
  };
  return renderToStaticMarkup(
    <FilterGridProvider
      url={createStillUrl()}
      storage={NO_STORAGE}
      def={def}
      rows={ROWS}
      scope={scope}
      initialState={{ query: readGridQuery(def, queryString) }}
    >
      {element}
    </FilterGridProvider>,
  );
}

function listPills(html: string): string[] {
  return [...html.matchAll(/data-pill="[^"]*"><bdi>([^<]+)/g)].map(
    (match) => match[1],
  );
}

const SIDEBAR = (
  <FilterSidebar>
    <FilterSidebarLayout>{null}</FilterSidebarLayout>
  </FilterSidebar>
);

describe("the controls of the new field types", () => {
  test("an array field with no options looks its values up", () => {
    const html = render(SIDEBAR, "f.labels.in=x", undefined, ["labels"]);
    expect(html).toContain('data-filter="labels"');
    expect(html).toContain('role="combobox"');
    expect(html).toContain(">x<");
  });
});

describe("an operator and its value editor", () => {
  const size = DEF.fields[2];
  const created = DEF.fields[6];
  const FILTER_DEF = { ...DEF, filters: DEF.fields.map((field) => field.key) };

  function createOpsSource(
    ops: Record<string, FilterOp[]>,
    allows: (query: QueryState) => boolean = () => true,
  ): DataSource {
    return patchSource({ filterOps: ops, allows }, FILTER_DEF, ROWS);
  }

  const createdOps = {
    created_at: ["in_period", "between", "gte", "lte"] as FilterOp[],
  };

  function renderFilter(
    field: BaseGridDef["fields"][number],
    queryString: string,
    source: DataSource,
  ): string {
    return renderGrid(<FieldFilter field={field} />, {
      def: FILTER_DEF,
      source,
      queryString,
    });
  }

  test("with no filter the control opens on the filter type's usual operator when it is available", () => {
    const unavailable = renderFilter(
      size,
      "",
      createOpsSource(
        { size: ["between", "gt"] },
        (query) => !query.filters.some((filter) => filter.op === "between"),
      ),
    );
    expect(unavailable).toContain(">greater than<");
    expect(unavailable).toContain('data-filter="size.value"');
  });

  test("a date filter names its operator in the dates' words and picks one date or two", () => {
    const source = createOpsSource(createdOps);
    const on = renderFilter(created, "f.created_at.gte=2026-03-03", source);
    expect(on).toContain(">on or after<");
    expect(on).toContain('data-filter="created_at.value"');
    expect(on).toContain('aria-label="Pick a Created date"');
    expect(on).not.toContain('aria-label="Pick Created dates"');
    const before = renderFilter(created, "f.created_at.lte=2026-03-03", source);
    expect(before).toContain(">on or before<");
    const range = renderFilter(
      created,
      "f.created_at.between=2026-03-03..2026-03-09",
      source,
    );
    expect(range).toContain(">between<");
    expect(range).toContain('aria-label="Pick Created dates"');
    const idle = renderFilter(created, "", source);
    expect(idle).toContain(">in period<");
    expect(idle).toContain('data-filter="created_at.period"');
  });

  test("an operator the data cannot answer keeps the filter it already holds", () => {
    const probe = (query: QueryState) =>
      query.filters.some(
        (filter) =>
          filter.op === "not_between" && "min" in filter && filter.min === "x",
      );
    const unavailable = renderFilter(
      size,
      "f.size.not_between=5..9",
      createOpsSource(
        { size: ["between", "not_between"] },
        (query) => !probe(query),
      ),
    );
    expect(unavailable).toContain(">not between<");
    expect(unavailable).toMatch(/data-filter="size\.max"(?![^>]*disabled)/);
  });

  test("the bound filter reads the field's first filter, in the query's order", () => {
    const html = render(SIDEBAR, "f.size.lt=9&f.size.gt=5", undefined, [
      "size",
    ]);
    expect(html).toContain(">greater than<");
    expect(html).toContain('data-filter="size.value"');
    expect(html).toContain('value="5"');
  });
});

describe("the pills of the new filters", () => {
  test("each says its operator in the messages' words", () => {
    const html = render(
      <FilterPills activeOnly />,
      [
        "f.size.gt=5",
        "f.size.neq=9",
        "f.rate.between=1.5..2.5",
        "f.rate.blank=",
        "f.due.lte=2026-03-01",
        "f.created_at.between=2026-03-03..2026-03-09",
        "f.name.starts_with=inv",
        "f.name.not_contains=draft",
        "f.folder.neq=inbox",
        "f.starred.in=false",
        "f.tags.all_of=red",
      ].join("&"),
    );
    expect(listPills(html)).toEqual([
      "Name: not contains “draft”, starts with “inv”",
      "Size: not equals 9, greater than 5",
      "Rate: 1.5 – 2.5, blank",
      "Starred: No",
      "Due: on or before 2026-03-01",
      "Created: 2026-03-03 – 2026-03-09",
      "Folder: not equals “inbox”",
      "Tags: all of Red",
    ]);
  });

  test("a range with one end open says so with an ellipsis", () => {
    const html = render(
      <FilterPills activeOnly />,
      "f.size.between=5..&f.rate.not_between=..2",
    );
    expect(listPills(html)).toEqual([
      "Size: from 5",
      "Rate: not between … – 2",
    ]);
  });

  test("the words are the host's to change", () => {
    const html = renderToStaticMarkup(
      <FilterGridProvider
        url={createStillUrl()}
        storage={NO_STORAGE}
        def={{ ...DEF, filters: DEF.fields.map((field) => field.key) }}
        rows={ROWS}
        initialState={{
          query: readGridQuery(
            { ...DEF, filters: DEF.fields.map((field) => field.key) },
            "f.size.gt=5&f.name.starts_with=inv&f.starred.in=true&f.rate.neq=2",
          ),
        }}
        messages={{
          ops: { number: { gt: "over" } },
          "chip-text": "«{value}»",
          "boolean-true": "On",
        }}
      >
        <FilterPills activeOnly />
      </FilterGridProvider>,
    );
    expect(listPills(html)).toEqual([
      "Name: starts with «inv»",
      "Size: over 5",
      "Rate: not equals 2",
      "Starred: On",
    ]);
  });
});

describe("a scope on the provider", () => {
  const scope: QueryScope = {
    filters: [
      { field: "folder", op: "eq", value: "inbox" },
      { field: "tags", op: "in", values: ["red"] },
    ],
  };

  test("is no chip, no control and no URL key", () => {
    const html = render(
      <>
        {SIDEBAR}
        <FilterPills activeOnly />
      </>,
      "f.starred.in=true&f.folder.eq=other&f.tags.in=blue&f.labels.in=x",
      scope,
    );
    expect(listPills(html)).toEqual(["Starred: Yes", "Labels: x"]);
    expect(html).not.toContain('data-field="folder"');
    expect(html).not.toContain('data-field="tags"');
    expect(html).toContain('data-field="labels"');
    expect(html).not.toContain('data-field="combine"');
  });

  test("leaves the same grid untouched without one", () => {
    const html = render(
      <>
        {SIDEBAR}
        <FilterPills activeOnly />
      </>,
      "f.folder.eq=other&f.starred.in=true",
    );
    expect(html).toContain('data-field="folder"');
    expect(html).toContain('data-field="combine"');
  });
});
