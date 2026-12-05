import { describe, expect, test } from "bun:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  NO_PERSISTENCE,
  type BaseGridDef,
  type DataSource,
  type FilterOp,
  type GridRow,
  type QueryScope,
  type QueryState,
} from "@kikstart/filter-grid";
import { createMemorySource } from "@kikstart/filter-grid/memory";

import { StaticFilterGridProvider } from "../provider/filter-grid-provider.tsx";
import { CardList } from "./card-list.tsx";
import { FieldFilter } from "./field-filter.tsx";
import { FilterBar, FilterChips } from "./filter-bar.tsx";
import { renderGrid, renderLoaded } from "./grid.fixture.tsx";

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
  return renderToStaticMarkup(
    <StaticFilterGridProvider
      def={{ ...DEF, filters }}
      rows={ROWS}
      scope={scope}
      queryString={queryString}
      columnPersistence={NO_PERSISTENCE}
    >
      {element}
    </StaticFilterGridProvider>,
  );
}

function listChips(html: string): string[] {
  return [
    ...html.matchAll(/data-chip="[^"]*" data-type="[^"]*"><bdi>([^<]+)/g),
  ].map((match) => match[1]);
}

describe("the controls of the new field types", () => {
  test("a boolean is a Yes / No select, an array a list, and each filter type says so", () => {
    const html = render(<FilterBar />);
    expect(html).toMatch(/data-field="starred" data-type="choice"/);
    expect(html).toMatch(/data-field="tags" data-type="array"/);
    expect(html).toMatch(/data-field="labels" data-type="array"/);
    expect(html).toMatch(/data-field="due" data-type="date"/);
    expect(html).toMatch(/data-field="rate" data-type="number"/);
    expect(html).toMatch(/data-field="name" data-type="text"/);
    expect(html).not.toContain("(blank)");
    const starred = render(<FilterBar />, "f.starred.in=true", undefined, [
      "starred",
    ]);
    expect(starred).toContain(">Yes<");
  });

  test("an array field with no options looks its values up", () => {
    const html = render(<FilterBar />, "f.labels.in=x", undefined, ["labels"]);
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
    const source = createMemorySource(FILTER_DEF, ROWS);
    return {
      ...source,
      capabilities: {
        ...source.capabilities,
        filterOps: { ...source.capabilities.filterOps, ...ops },
        allows: (query) => allows(query) && source.capabilities.allows(query),
      },
    };
  }

  const sizeOps = { size: ["between", "gt", "not_between"] as FilterOp[] };
  const createdOps = {
    created_at: [
      "eq",
      "gt",
      "between",
      "not_between",
      "in_period",
    ] as FilterOp[],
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

  test("a number filter shows its operator, with one value or two", () => {
    const source = createOpsSource(sizeOps);
    const between = renderFilter(size, "", source);
    expect(between).toContain('data-filter="size.op"');
    expect(between).toContain(">between<");
    expect(between).toContain('data-filter="size.min"');
    expect(between).toContain('data-filter="size.max"');
    const greater = renderFilter(size, "f.size.gt=5", source);
    expect(greater).toContain(">greater than<");
    expect(greater).toContain('data-filter="size.value"');
    expect(greater).toContain('aria-label="Size value"');
    expect(greater).not.toContain('data-filter="size.max"');
    const not = renderFilter(size, "f.size.not_between=5..9", source);
    expect(not).toContain(">not between<");
    expect(not).toContain('data-filter="size.max"');
  });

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
    const on = renderFilter(created, "f.created_at.eq=2026-03-03", source);
    expect(on).toContain(">on<");
    expect(on).toContain('data-filter="created_at.value"');
    expect(on).toContain('aria-label="Pick a Created date"');
    expect(on).not.toContain('aria-label="Pick Created dates"');
    const after = renderFilter(created, "f.created_at.gt=2026-03-03", source);
    expect(after).toContain(">after<");
    const not = renderFilter(
      created,
      "f.created_at.not_between=2026-03-03..2026-03-09",
      source,
    );
    expect(not).toContain(">not between<");
    expect(not).toContain('aria-label="Pick Created dates"');
    const idle = renderFilter(created, "", source);
    expect(idle).toContain(">in period<");
    expect(idle).toContain('data-filter="created_at.preset"');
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
    const html = render(<FilterBar />, "f.size.lt=9&f.size.gt=5", undefined, [
      "size",
    ]);
    expect(html).toContain(">greater than<");
    expect(html).toContain('data-filter="size.value"');
    expect(html).toContain('value="5"');
  });
});

describe("the chips of the new filters", () => {
  test("each says its operator in the messages' words", () => {
    const html = render(
      <FilterChips />,
      [
        "f.size.gt=5",
        "f.size.neq=9",
        "f.rate.between=1.5..2.5",
        "f.rate.blank=",
        "f.due.lt=2026-03-01",
        "f.created_at.not_between=2026-03-03..2026-03-09",
        "f.name.starts_with=inv",
        "f.name.not_contains=draft",
        "f.folder.neq=inbox",
        "f.starred.in=false",
        "f.tags.all_of=red",
      ].join("&"),
    );
    expect(listChips(html)).toEqual([
      "Name not contains “draft”",
      "Name starts with “inv”",
      "Size not equals 9",
      "Size greater than 5",
      "Rate between 1.5 and 2.5",
      "Rate blank",
      "Starred any of:",
      "Due before 2026-03-01",
      "Created not between 2026-03-03 and 2026-03-09",
      "Folder not equals “inbox”",
      "Tags all of:",
      "Sort: Created ↓",
    ]);
    expect(html).toContain(">No<");
    expect(html).toContain(">Red<");
  });

  test("a range with one end open says so with an ellipsis", () => {
    const html = render(
      <FilterChips />,
      "f.size.between=5..&f.rate.not_between=..2",
    );
    expect(listChips(html)).toEqual([
      "Size between 5 and …",
      "Rate not between … and 2",
      "Sort: Created ↓",
    ]);
  });

  test("the words are the host's to change", () => {
    const html = renderToStaticMarkup(
      <StaticFilterGridProvider
        def={{ ...DEF, filters: DEF.fields.map((field) => field.key) }}
        rows={ROWS}
        queryString="f.size.gt=5&f.name.starts_with=inv&f.starred.in=true&f.rate.neq=2"
        columnPersistence={NO_PERSISTENCE}
        messages={{
          ops: { number: { gt: "over" } },
          "chip-text": "«{value}»",
          "boolean-true": "On",
        }}
      >
        <FilterChips />
      </StaticFilterGridProvider>,
    );
    expect(listChips(html)).toEqual([
      "Name starts with «inv»",
      "Size over 5",
      "Rate not equals 2",
      "Starred any of:",
      "Sort: Created ↓",
    ]);
    expect(html).toContain(">On<");
  });
});

describe("the text filter, bound", () => {
  test("shows the field's first text filter with its operator", () => {
    const html = render(
      <FilterBar />,
      "f.name.contains=inv&f.folder.blank=",
      undefined,
      ["name", "folder"],
    );
    expect(html).toContain('aria-label="Name contains"');
    expect(html).toContain('value="inv"');
    expect(html).toMatch(/data-filter="folder\.op"[^>]*>.*?>blank</s);
    expect(html).not.toContain('data-filter="folder.value"');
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
        <FilterBar />
        <FilterChips />
      </>,
      "f.starred.in=true&f.folder.eq=other&f.tags.in=blue",
      scope,
    );
    expect(listChips(html)).toEqual(["Starred any of:", "Sort: Created ↓"]);
    expect(html).not.toContain('data-field="folder"');
    expect(html).not.toContain('data-field="tags"');
    expect(html).toContain('data-field="labels"');
    expect(html).not.toContain('data-field="combine"');
  });

  test("leaves the same grid untouched without one", () => {
    const html = render(<FilterBar />, "f.folder.eq=other");
    expect(html).toContain('data-field="folder"');
    expect(html).toContain('data-field="combine"');
  });
});

describe("a cell of the new field types", () => {
  test("a boolean reads in the messages' words and an array as a list", async () => {
    const html = await renderLoaded(
      <CardList titleField="name" badgeField="starred" />,
      { def: DEF, rows: ROWS },
    );
    expect(html).toContain("<bdi>Yes</bdi>");
    expect(html).toContain("<bdi>Red, Blue</bdi>");
    expect(html).toContain("<bdi>1.5</bdi>");
    expect(html).toContain("Mar 1, 2026");
  });
});
