import { SelectContent } from "@ui-sdk/react/select";
import { describe, expect, test } from "bun:test";
import * as React from "react";
import { Children, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  createBoardStore,
  DEFAULT_PAGE_SIZE,
  defaultColumns,
  getLaneQueries,
  getField,
  SourceError,
  type BaseFieldDef,
  type BaseGridDef,
  type DataSource,
  type DataSourceCapabilities,
  type Filter,
  type FilterOp,
  type GridRow,
  type GridValue,
  type TotalResult,
} from "@kikstart/filter-grid";
import {
  formatMessage,
  type Format,
  type PartialMessages,
} from "@kikstart/filter-grid/messages";

import {
  FilterGridContext,
  type FilterGridContextValue,
} from "../provider/filter-grid-context.tsx";
import { CardList, fitCardColumns, resolveCardColumns } from "./card-list.tsx";
import { ColumnMarks, ColumnsMenu } from "./columns-menu.tsx";
import { CombineToggle } from "./combine-toggle.tsx";
import { CountDisplay, TotalFooter } from "./count-display.tsx";
import { DataGrid } from "./data-grid.tsx";
import { FacetPanel } from "./facet-panel.tsx";
import { FieldFilter } from "./field-filter.tsx";
import { ReasonDisplayContext } from "./field-frame.tsx";
import { TEST_FIELDS, TEST_GRID_DEF, TEST_ROWS } from "./fields.fixture.ts";
import {
  FilterBar,
  FilterChips,
  SearchFilter,
  SortControl,
} from "./filter-bar.tsx";
import { FilterSidebar } from "./filter-sidebar.tsx";
import {
  createFixtureValue,
  createMemoryDataSource,
  loadValue,
  patchSource,
  renderGrid,
  renderLoaded,
  renderValue,
  type GridFixture,
} from "./grid.fixture.tsx";
import { LayoutSwitch } from "./layout-switch.tsx";
import { formatLoaded, formatRows, FormatProvider } from "./messages.tsx";
import { StatusBoard } from "./status-board.tsx";

const noop = () => undefined;
const OWNER: BaseFieldDef = {
  key: "owner",
  label: "Owner",
  type: "enum",
  nullable: true,
  options: [{ value: "ann", label: "Ann" }],
};
const CUSTOMER: BaseFieldDef = {
  key: "customer",
  label: "Customer",
  type: "id",
  nullable: true,
  lookup: { labelField: "customer_name" },
};
const COLOURS: BaseFieldDef = {
  key: "colours",
  label: "Colours",
  type: "array",
  nullable: true,
  options: [{ value: "red", label: "Red" }],
};
const FILTER_FIELDS = [...TEST_GRID_DEF.fields, OWNER, CUSTOMER, COLOURS];
const FILTER_DEF: BaseGridDef = {
  ...TEST_GRID_DEF,
  fields: FILTER_FIELDS,
  filters: FILTER_FIELDS.map((field) => field.key),
};
const TOTALS_DEF: BaseGridDef = {
  ...TEST_GRID_DEF,
  totalFields: ["total", "number"],
};
const TOO_MANY: PartialMessages = { errors: { too_many: "Too many" } };

function fieldOf(key: string, def: BaseGridDef = FILTER_DEF): BaseFieldDef {
  const field = getField(def, key);
  if (!field) {
    throw new Error(`no field ${key}`);
  }
  return field;
}

function withSource(
  patch: Partial<DataSource>,
  def: BaseGridDef = TEST_GRID_DEF,
  rows: GridRow[] = TEST_ROWS,
): DataSource {
  return { ...createMemoryDataSource(def, rows), ...patch };
}

function withCapabilities(
  patch: Partial<DataSourceCapabilities>,
  def: BaseGridDef = FILTER_DEF,
): DataSource {
  return patchSource(patch, def);
}

function withOps(
  key: string,
  ops: FilterOp[],
  refused: FilterOp[] = [],
): DataSource {
  return withCapabilities({
    filterOps: { [key]: ops },
    allows: (query) =>
      !query.filters.some(
        (filter) => filter.field === key && refused.includes(filter.op),
      ),
  });
}

function withTotals(totals: TotalResult[], def = TOTALS_DEF): DataSource {
  return withSource({ fetchTotals: async () => totals }, def);
}

function withCount(count: number, capped = false): DataSource {
  return withSource({ fetchCount: async () => ({ count, capped }) });
}

function filtered(filter: Filter, fixture: GridFixture = {}) {
  const value = createFixtureValue({ def: FILTER_DEF, ...fixture });
  value.actions.dispatch({ type: "setFilter", filter });
  return value;
}

function renderFiltered(
  element: ReactElement,
  filter: Filter,
  fixture: GridFixture = {},
): string {
  return renderValue(filtered(filter, fixture), element, fixture);
}

function hideColumn(value: FilterGridContextValue, key: string) {
  value.state.columns.setColumns(
    defaultColumns(value.meta.def.fields).map((column) =>
      column.key === key ? { ...column, visible: false } : column,
    ),
  );
}

interface HookDispatcher {
  useState: (initial: unknown) => [unknown, () => void];
  use: (context: { _currentValue: unknown }) => unknown;
  useSyncExternalStore: (
    subscribe: unknown,
    getSnapshot: () => unknown,
  ) => unknown;
}

interface ElementProps {
  children?: ReactNode;
  [prop: string]: unknown;
}

type ShallowElement = ReactElement<ElementProps>;

const REACT_INTERNALS = (
  React as unknown as Record<string, { H: HookDispatcher | null }>
).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;

// No DOM runs here, so a callback a control hands its parts is reached by rendering one level at a time.
function renderShallow(
  element: ReactElement,
  value: FilterGridContextValue,
): ShallowElement {
  const previous = REACT_INTERNALS.H;
  REACT_INTERNALS.H = {
    useState: (initial) => [
      typeof initial === "function" ? initial() : initial,
      noop,
    ],
    use: (context) =>
      (context as unknown) === FilterGridContext
        ? value
        : context._currentValue,
    useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
  };
  try {
    const component = element.type as (props: unknown) => ShallowElement;
    return component(element.props);
  } finally {
    REACT_INTERNALS.H = previous;
  }
}

function renderFrame(
  value: FilterGridContextValue,
  key: string,
): ShallowElement {
  const bound = renderShallow(<FieldFilter field={fieldOf(key)} />, value);
  return renderShallow(renderShallow(bound, value), value);
}

function listElements(element: ShallowElement): ShallowElement[] {
  return Children.toArray(element.props.children) as ShallowElement[];
}

function findChild(element: ShallowElement, type: unknown): ShallowElement {
  const found = listElements(element).find((child) =>
    typeof type === "string"
      ? (child.type as { name?: string }).name === type
      : child.type === type,
  );
  if (!found) {
    throw new Error("no such child");
  }
  return found;
}

function choose(select: ShallowElement, op: FilterOp) {
  (select.props.onOpChange as (op: FilterOp) => void)(op);
}

function listOptions(content: ShallowElement) {
  return listElements(content).map(({ props }) => ({
    value: props.value,
    label: props.label,
    disabled: props.disabled,
    reason: props.reason,
  }));
}

function listFieldFilters(value: FilterGridContextValue, key: string) {
  return value.state.query
    .getQuery()
    .filters.filter((filter) => filter.field === key);
}

function formatIn(locale: string, messages?: PartialMessages): Format {
  return (key, params) => formatMessage(messages, locale, key, params);
}

describe("each component mounts inside the provider", () => {
  test("DataGrid", async () => {
    const html = await renderLoaded(<DataGrid />);
    expect(html).toContain('data-part="grid"');
    expect(html).toContain('role="grid"');
    expect(html).toContain('data-header="status"');
    expect(html).toContain("6 rows loaded");
    expect(html).toContain("end of results");
    expect(html).toContain('aria-label="Select all loaded rows"');
  });

  test("DataGrid parts compose under a Root, and a part needs one", async () => {
    const html = await renderLoaded(
      <DataGrid.Root>
        <DataGrid.Body />
        <DataGrid.Toolbar>
          <DataGrid.Status />
        </DataGrid.Toolbar>
      </DataGrid.Root>,
    );
    expect(html).toContain('role="grid"');
    expect(html).toContain("6 rows loaded");
    expect(html).not.toContain("columns-menu-trigger");
    expect(html.indexOf('data-part="grid-scroller"')).toBeLessThan(
      html.indexOf('data-part="grid-status"'),
    );
    expect(() => renderGrid(<DataGrid.Status />)).toThrow("DataGrid.Root");
  });

  test("DataGrid with a sort, a header filter and hidden columns", async () => {
    const value = createFixtureValue();
    value.actions.dispatch({
      type: "setSort",
      field: "total",
      direction: "asc",
    });
    value.actions.dispatch({
      type: "setFilter",
      filter: { field: "status", op: "in", values: ["open"] },
    });
    hideColumn(value, "note");
    await loadValue(value);
    const html = renderValue(value, <DataGrid />);
    expect(html).toContain('data-header-sort="total"');
    expect(html).toContain('data-sorted="asc"');
    expect(html).toContain('aria-label="Status options"');
    expect(html).toMatch(
      /<button(?=[^>]*data-header-menu="status")(?=[^>]*data-active="")/,
    );
    expect(html).not.toContain('data-header="note"');
  });

  test("DataGrid states", async () => {
    expect(await renderLoaded(<DataGrid />, { rows: [] })).toContain(
      "No rows match.",
    );
    const pending = withSource({ fetchPage: () => new Promise(noop) });
    const loading = await renderLoaded(<DataGrid />, { source: pending });
    expect(loading).toContain("Loading…");
    expect(loading).not.toContain('data-status="loaded"');
    expect(renderGrid(<DataGrid />, { rows: [] })).not.toContain(
      'data-status="loaded"',
    );
    expect(await renderLoaded(<DataGrid />, { rows: [] })).toContain(
      'data-status="loaded"',
    );
    const broken = withSource({
      fetchPage: async () => {
        throw new SourceError("broke");
      },
    });
    expect(
      await renderLoaded(<DataGrid />, {
        source: broken,
        messages: { errors: { broke: "It broke" } },
      }),
    ).toContain("It broke");
  });

  test("ColumnsMenu", () => {
    const html = renderGrid(<ColumnsMenu />);
    expect(html).toContain('data-part="columns-menu-trigger"');
    expect(html).toContain("Columns");
  });

  test("CardList", async () => {
    const html = await renderLoaded(
      <CardList titleField="number" badgeField="status" />,
    );
    expect(html).toContain('data-part="list"');
    expect(html).toContain("6 rows loaded");
  });

  test("CardList fits more cards per row as the list widens, up to maxColumns", () => {
    const widths = [0, 639, 640, 1023, 1024, 1439, 1440, 2400];
    expect(widths.map(fitCardColumns)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
    expect(resolveCardColumns(4, 2)).toBe(2);
    expect(resolveCardColumns(4, 0)).toBe(1);
    expect(resolveCardColumns(4, Number.NaN)).toBe(4);
  });

  test("CardList renders a field through its cell in the title, the badge and the body", async () => {
    const cells = Object.fromEntries(
      ["number", "status", "region"].map((key) => [
        key,
        (value: GridValue) => <mark data-cell={key}>{String(value)}</mark>,
      ]),
    );
    const html = await renderLoaded(
      <CardList cells={cells} titleField="number" badgeField="status" />,
    );
    const first = TEST_ROWS.find((row) => row.id === "row-5")!;
    expect(html).toContain(
      `<bdi>Number</bdi> <mark data-cell="number">${first.number}</mark>`,
    );
    expect(html).toContain(
      `<span class="qg-badge" data-value="${first.status}"><mark data-cell="status">${first.status}</mark></span>`,
    );
    expect(html).toContain(
      `<dd><mark data-cell="region">${first.region}</mark></dd>`,
    );
    expect(html).toContain("<dd><bdi>");
  });

  test("StatusBoard lays out one lane per value of the lane field", () => {
    const html = renderGrid(
      <StatusBoard
        titleField="number"
        detailFields={["name", "total"]}
        transitions={[
          ["open", "done"],
          ["done", "open"],
        ]}
      />,
    );
    expect(html).toContain('data-part="board"');
    expect(html).toContain('data-column="open"');
    expect(html).toContain('data-column="done"');
    expect(html).toContain("Drag a card");
  });

  test("FilterBar, SortControl and SearchFilter", () => {
    const def: BaseGridDef = {
      ...TEST_GRID_DEF,
      fields: TEST_FIELDS.map((field) => ({
        ...field,
        sortable: field.key === "total",
      })),
    };
    const html = renderGrid(
      <FilterBar>
        <SearchFilter />
        <SortControl />
      </FilterBar>,
      { def },
    );
    expect(html).toContain('role="toolbar"');
    expect(html).toContain('placeholder="Search: Name"');
    expect(html).toContain('aria-label="Sort by"');
    expect(html).toContain('aria-label="Descending"');
  });

  test("a disabled control carries its reason", () => {
    const fixture = { queryString: "edit=1", editable: ["name"] };
    const html = renderGrid(<SortControl />, fixture);
    expect(html).toContain("data-unavailable");
    expect(html).toContain('title="Leave Edit mode to change this."');
    expect(html).not.toContain("data-field-reason");
    expect(
      renderGrid(
        <ReasonDisplayContext value={true}>
          <SortControl />
        </ReasonDisplayContext>,
        fixture,
      ),
    ).toContain("data-field-reason");
  });

  test("each filter variant", () => {
    const status = fieldOf("status");
    const multiple = renderFiltered(<FieldFilter field={status} />, {
      field: "status",
      op: "in",
      values: ["open", "done"],
    });
    expect(multiple).toContain('aria-label="Status filter"');
    expect(multiple).toContain("data-multiple");
    const known = filtered({
      field: "customer",
      op: "in",
      values: ["a", "b"],
    });
    known.actions.rememberLabel("customer", "a", "Alpha");
    known.actions.rememberLabel("customer", "b", "Beta");
    const lookup = renderValue(known, <FieldFilter field={CUSTOMER} />);
    expect(lookup).toContain("Alpha");
    expect(lookup).toContain('aria-label="Remove Beta"');
    const money = renderFiltered(<FieldFilter field={fieldOf("total")} />, {
      field: "total",
      op: "between",
      min: "1000",
      max: "2000",
    });
    expect(money).toContain('data-type="number"');
    expect(money).toContain('aria-label="Total from"');
    expect(money).toContain('aria-label="Total to"');
    const created = fieldOf("created_at");
    const dates = renderGrid(<FieldFilter field={created} />, {
      def: FILTER_DEF,
    });
    expect(dates).toContain('data-type="date"');
    expect(dates).toContain('aria-label="Created period"');
    expect(dates).not.toContain('aria-label="Pick Created dates"');
    const custom = renderFiltered(<FieldFilter field={created} />, {
      field: "created_at",
      op: "between",
      min: "2026-01-01",
      max: "2026-01-31",
    });
    expect(custom).toContain('aria-label="Pick Created dates"');
    expect(custom).toContain(">between<");
    const preset = renderFiltered(<FieldFilter field={created} />, {
      field: "created_at",
      op: "in_period",
      preset: "last-7-days",
    });
    expect(preset).toContain("Last 7 days");
    expect(preset).toContain('data-filter="created_at.preset"');
    expect(preset).not.toContain('aria-label="Pick Created dates"');
  });

  test("a nullable field words its blank value through the messages", () => {
    const blank = renderFiltered(<FieldFilter field={OWNER} />, {
      field: "owner",
      op: "in",
      values: [null, "ann"],
    });
    expect(blank).toContain("(blank)");
    expect(blank).toContain("Ann");
    const nobody: Filter = { field: "customer", op: "in", values: [null] };
    const leeg = { messages: { "blank-value": "(leeg)" } };
    const translated = renderFiltered(
      <FieldFilter field={CUSTOMER} />,
      nobody,
      leeg,
    );
    expect(translated).toContain("(leeg)");
    expect(translated).toContain('aria-label="Remove (leeg)"');
    const nested = renderFiltered(
      <FormatProvider messages={{ "remove-chip": "Verwyder {label}" }}>
        <FieldFilter field={CUSTOMER} />
      </FormatProvider>,
      nobody,
      leeg,
    );
    expect(nested).toContain('aria-label="Verwyder (leeg)"');
    const plain = renderGrid(<FieldFilter field={fieldOf("status")} />, {
      def: FILTER_DEF,
    });
    expect(plain).not.toContain("(blank)");
  });

  test("FieldFilter lists the ops the source allows, each unavailable one with its reason", () => {
    const source = withOps(
      "total",
      ["between", "gt", "not_between"],
      ["not_between"],
    );
    const value = createFixtureValue({ def: FILTER_DEF, source });
    const select = renderShallow(
      findChild(renderFrame(value, "total"), "OpSelect"),
      value,
    );
    expect(select.props.value).toBe("between");
    expect(listOptions(findChild(select, SelectContent))).toEqual([
      { value: "between", label: "between", disabled: false, reason: null },
      {
        value: "gt",
        label: "greater than",
        disabled: false,
        reason: null,
      },
      {
        value: "not_between",
        label: "not between",
        disabled: true,
        reason: "Not available with the current query.",
      },
    ]);
    const total = fieldOf("total");
    const html = renderGrid(<FieldFilter field={total} />, {
      def: FILTER_DEF,
      source: withOps("total", ["between", "gt"]),
    });
    expect(html).toContain('aria-label="Total operator"');
    expect(html).toContain('data-filter="total.op"');
    const alone = renderGrid(<FieldFilter field={total} />, {
      def: FILTER_DEF,
      source: withOps("total", ["between"]),
    });
    expect(alone).not.toContain('data-filter="total.op"');
    expect(alone).toContain('data-filter="total.min"');
  });

  test("choosing a blank operator filters at once, and another waits for a value", () => {
    const source = withOps("note", ["contains", "blank", "not_blank"]);
    const value = createFixtureValue({ def: FILTER_DEF, source });
    const select = findChild(renderFrame(value, "note"), "OpSelect");
    choose(select, "blank");
    choose(select, "contains");
    expect(listFieldFilters(value, "note")).toEqual([
      { field: "note", op: "blank" },
    ]);
    const blank = renderValue(value, <FieldFilter field={fieldOf("note")} />);
    expect(blank).toContain(">blank<");
    expect(blank).not.toContain('data-filter="note.value"');
  });

  test("switching the operator keeps what it can of the value", () => {
    const source = withOps("total", ["between", "gt", "not_between"]);
    const value = filtered(
      { field: "total", op: "between", min: "5", max: "9" },
      { source },
    );
    const select = findChild(renderFrame(value, "total"), "OpSelect");
    choose(select, "gt");
    expect(listFieldFilters(value, "total")).toEqual([
      { field: "total", op: "gt", value: "5" },
    ]);
    choose(select, "not_between");
    expect(listFieldFilters(value, "total")).toEqual([
      { field: "total", op: "not_between", min: "5", max: "9" },
    ]);
  });

  test("the list editor is a select over options and a lookup over anything else", () => {
    const options = renderFiltered(<FieldFilter field={fieldOf("status")} />, {
      field: "status",
      op: "in",
      values: ["open"],
    });
    expect(options).toContain('data-type="choice"');
    expect(options).toMatch(/<button[^>]*data-filter="status"/);
    expect(options).toContain('data-filter-clear="status"');
    const lookup = renderGrid(<FieldFilter field={CUSTOMER} />, {
      def: FILTER_DEF,
    });
    expect(lookup).toMatch(/<input[^>]*data-filter="customer"/);
    expect(lookup).toContain('role="combobox"');
  });

  test("a (blank) choice is allowed only for any of, on a nullable field that is not an array", () => {
    const isBlankAvailable = (filter: Filter) => {
      const value = filtered(filter);
      const frame = renderFrame(value, filter.field);
      const editor = renderShallow(findChild(frame, "ValueEditor"), value);
      return renderShallow(editor, value).props.blank;
    };
    expect(
      isBlankAvailable({ field: "owner", op: "in", values: ["ann"] }),
    ).toBe(true);
    expect(
      isBlankAvailable({ field: "owner", op: "none_of", values: ["ann"] }),
    ).toBe(false);
    expect(
      isBlankAvailable({ field: "status", op: "in", values: ["open"] }),
    ).toBe(false);
    expect(
      isBlankAvailable({ field: "colours", op: "in", values: ["red"] }),
    ).toBe(false);
    const html = renderFiltered(<FieldFilter field={OWNER} />, {
      field: "owner",
      op: "in",
      values: [null, "ann"],
    });
    expect(html).toContain("(blank) and Ann");
  });

  test("the text editor names its field and operator", () => {
    const name = fieldOf("name");
    const short = renderFiltered(<FieldFilter field={name} />, {
      field: "name",
      op: "contains",
      value: "in",
    });
    expect(short).toContain('data-type="text"');
    expect(short).toContain('aria-label="Name contains"');
    expect(short).toContain('data-filter="name.value"');
    expect(short).toContain('value="in"');
    const long = renderFiltered(<FieldFilter field={name} />, {
      field: "name",
      op: "starts_with",
      value: "inv",
    });
    expect(long).toContain('aria-label="Name starts with"');
    expect(long).toContain('value="inv"');
  });

  test("an unavailable FieldFilter carries its reason", () => {
    const unavailable = renderGrid(
      <ReasonDisplayContext value={true}>
        <FieldFilter field={fieldOf("note")} />
      </ReasonDisplayContext>,
      {
        def: FILTER_DEF,
        source: withOps("note", ["contains"], ["contains"]),
      },
    );
    expect(unavailable).toContain("data-unavailable");
    expect(unavailable).toContain("Not available with the current query.");
    expect(unavailable).toContain('aria-label="Note contains"');
    expect(unavailable).toMatch(/data-filter="note\.value"[^>]*disabled/);
  });

  test("CombineToggle keeps Match all reachable when Match any is unavailable", () => {
    const unavailable = renderGrid(<CombineToggle />, {
      source: withCapabilities(
        { allows: (query) => query.combine === "and" },
        TEST_GRID_DEF,
      ),
    });
    expect(unavailable).toContain("Match all");
    expect(unavailable).toContain("Match any");
    expect(unavailable).toContain(
      'title="Not available with the current query."',
    );
    expect(unavailable).toMatch(/data-combine="or"[^>]*disabled/);
    expect(unavailable).not.toMatch(/data-combine="and"[^>]*disabled/);
  });

  test("FilterChips with one chip per field and one remove per value", () => {
    const html = renderGrid(<FilterChips />, {
      queryString: "f.status.in=open&f.status.in=done",
    });
    expect(html.match(/data-chip=/g)).toHaveLength(2);
    expect(html.match(/data-chip-remove="filter:status:in"/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Remove Status any of: Done"');
    expect(html).toContain('data-chip-value="open"');
  });

  test("FilterSidebar", () => {
    const html = renderGrid(
      <FilterSidebar>
        <span>body</span>
      </FilterSidebar>,
      { queryString: "f.status.in=open&f.region.in=north" },
    );
    expect(html).toContain('data-part="filter-sidebar-trigger"');
    expect(html).toContain('data-sidebar-active="2"');
  });

  test("FacetPanel", async () => {
    const html = await renderLoaded(<FacetPanel field="status" />, {
      queryString: "f.status.in=open",
    });
    expect(html).toContain('data-facet="open"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain(">6<");
    expect(html).toContain("Counts follow the other filters.");
  });

  test("FacetPanel on a list field counts each value, presses the filtered one and shows no total for All", async () => {
    const tags: BaseFieldDef = {
      key: "tags",
      label: "Tags",
      type: "array",
      nullable: true,
      options: [
        { value: "a", label: "Tag A" },
        { value: "b", label: "Tag B" },
      ],
    };
    const def: BaseGridDef = {
      ...TEST_GRID_DEF,
      fields: [...TEST_GRID_DEF.fields, tags],
      filters: [...(TEST_GRID_DEF.filters ?? []), "tags"],
    };
    const rows = TEST_ROWS.map((row, index) => ({
      ...row,
      tags: [["a"], ["a", "b"], null][index % 3],
    }));
    const html = await renderLoaded(<FacetPanel field="tags" />, {
      def,
      rows,
      queryString: "f.tags.in=b",
    });
    expect(html).toContain('data-facet="b" aria-pressed="true"');
    expect(html).toContain('data-facet="a" aria-pressed="false"');
    expect(html).toMatch(
      /Tag A<\/bdi><bdi class="qg-facet-count" data-facet-count="true">4</,
    );
    expect(html).toMatch(
      /Tag B<\/bdi><bdi class="qg-facet-count" data-facet-count="true">2</,
    );
    expect(html).toMatch(
      /All<\/bdi><bdi class="qg-facet-count" data-facet-count="true"><\/bdi>/,
    );
  });

  test("LayoutSwitch", () => {
    const html = renderGrid(
      <LayoutSwitch
        layouts={[
          { layout: "table", label: "Table" },
          { layout: "list", label: "List" },
        ]}
      />,
    );
    expect(html).toContain('data-layout="list"');
    expect(html).toContain('aria-label="Layout"');
    expect(html).not.toContain("segmented-control-indicator");
  });

  test("CountDisplay", async () => {
    const capped = await renderLoaded(<CountDisplay />, {
      source: withCount(10000, true),
    });
    expect(capped).toContain("10,000+ rows");
    expect(capped).toContain("Exact count");
    expect(renderGrid(<CountDisplay />)).toContain("Counting…");
    expect(
      await renderLoaded(<CountDisplay />, { source: withCount(1) }),
    ).toContain("1 row<");
  });

  test("TotalFooter", async () => {
    const live = await renderLoaded(<TotalFooter />, {
      def: TOTALS_DEF,
      source: withTotals([
        { field: "total", available: true, sum: 123456, rows: 2 },
        { field: "number", available: true, sum: 2001, rows: 2 },
      ]),
    });
    expect(live).toContain('data-total-field="total"');
    expect(live).toContain("Total sum");
    expect(live).toContain("1,234.56");
    expect(live).toContain('data-total-field="number"');
    expect(live).toContain("Number sum");
    expect(live).toContain("2,001");
    expect(live).toContain('data-total="live"');
    expect(live).not.toContain("summed live");
    expect(live).toContain('data-total-average="61728"');
    expect(live).toContain("avg 617.28");
    expect(live).toContain('title="Number average"');
    expect(live).toContain("avg 1,000.5");
    const empty = await renderLoaded(<TotalFooter />, {
      def: TOTALS_DEF,
      source: withTotals([
        { field: "total", available: true, sum: 0, rows: 0 },
        { field: "number", available: true, sum: 0, rows: 0 },
      ]),
    });
    expect(empty).not.toContain("data-total-average");
    const tooMany = { code: "too_many", params: {}, available: false as const };
    const refused = await renderLoaded(<TotalFooter />, {
      def: TOTALS_DEF,
      source: withTotals([
        { field: "total", ...tooMany },
        { field: "number", ...tooMany },
      ]),
      messages: TOO_MANY,
    });
    expect(refused.match(/Too many/g)).toHaveLength(1);
    expect(refused).toContain('data-total="unavailable"');
    expect(renderGrid(<TotalFooter />, { def: TOTALS_DEF })).toContain(
      "Totalling…",
    );
    expect(renderGrid(<TotalFooter />)).toBe("");
  });

  test("DataGrid totals render one cell per column, the sum under its own field", async () => {
    const live = withTotals([
      { field: "total", available: true, sum: 123456, rows: 2 },
    ]);
    const def: BaseGridDef = { ...TEST_GRID_DEF, totalFields: ["total"] };
    const html = await renderLoaded(<DataGrid />, { def, source: live });
    expect(html).toContain('data-part="grid-totals"');
    expect(html).toContain(
      'data-type="money" data-total-field="total" data-total="live"',
    );
    expect(html).toContain("1,234.56");
    expect(html).not.toContain('data-part="grid-total-caption"');
    expect(html).toContain('class="qg-total-label">Total<');
    const refused = await renderLoaded(<DataGrid />, {
      def,
      source: withTotals(
        [{ field: "total", available: false, code: "too_many", params: {} }],
        def,
      ),
      messages: TOO_MANY,
    });
    expect(refused).toContain("No total for this filter.");
    expect(refused.match(/>Too many<\/bdi>/g)).toHaveLength(1);
    expect(refused).toContain('aria-description="Too many"');
    const pending = renderGrid(<DataGrid />, { def });
    expect(pending).toContain('data-total="loading"');
    const hiddenValue = createFixtureValue({ def, source: live });
    hideColumn(hiddenValue, "total");
    await loadValue(hiddenValue);
    const hidden = renderValue(hiddenValue, <DataGrid />);
    expect(hidden).toMatch(
      /data-part="grid-total-caption".*Total sum.*1,234\.56/,
    );
    expect(pending).not.toContain('data-part="grid-total-caption"');
    expect(await renderLoaded(<DataGrid />)).not.toContain("grid-totals");
  });
});

describe("messages", () => {
  test("plurals follow the locale's rules, not an English ternary", () => {
    expect(formatRows(formatIn("en"), 1)).toBe("1 row");
    expect(formatRows(formatIn("en"), 0)).toBe("0 rows");
    expect(formatRows(formatIn("de-DE"), 620000)).toBe("620.000 rows");
    expect(formatLoaded(formatIn("en"), 500, 1)).toBe(
      "500 rows loaded in 1 keyset page",
    );
    expect(formatLoaded(formatIn("de-DE"), 2000, 1200)).toBe(
      "2.000 rows loaded in 1.200 keyset pages",
    );
    const welsh = formatIn("cy", {
      rows: "{count, plural, two {two} few {few} other {other}}",
    });
    expect(formatRows(welsh, 2)).toBe("two");
    expect(formatRows(welsh, 3)).toBe("few");
  });

  test("the provider's locale formats every number, and a money field's own currency wins over the provider's", async () => {
    const rand: BaseFieldDef = {
      key: "levy",
      label: "Levy",
      type: "money",
      currency: "ZAR",
    };
    const euro: BaseFieldDef = {
      key: "fee",
      label: "Fee",
      type: "money",
      currency: "EUR",
    };
    const def: BaseGridDef = {
      ...TEST_GRID_DEF,
      fields: [...TEST_GRID_DEF.fields, rand, euro],
      totalFields: ["levy", "fee", "number"],
    };
    const rows = [{ ...TEST_ROWS[0], fee: 250000, levy: 0 }];
    const source = withSource(
      {
        fetchCount: async () => ({ count: 620000, capped: false }),
        fetchTotals: async () => [
          { field: "levy", available: true, sum: 123456, rows: 1200 },
          { field: "fee", available: true, sum: 123456, rows: 1200 },
          { field: "number", available: true, sum: 2001, rows: 1200 },
        ],
      },
      def,
      rows,
    );
    const html = await renderLoaded(
      <>
        <CountDisplay />
        <TotalFooter />
        <DataGrid />
      </>,
      { def, source, locale: "de-DE", currency: "USD" },
    );
    expect(html).toContain("620.000 rows");
    expect(html).toContain("1.234,56 ZAR");
    expect(html).toContain("1.234,56 €");
    expect(html).toContain("2.001");
    expect(html).toContain("2.500,00 €");
    expect(html).toContain("1,00 $");
    const plain = await renderLoaded(<CountDisplay />, {
      source: withCount(620000),
    });
    expect(plain).toContain("620,000 rows");
  });

  test("the provider's messages replace the defaults in every component", async () => {
    const html = await renderLoaded(
      <>
        <DataGrid />
        <CountDisplay />
        <FilterChips />
      </>,
      {
        source: withSource(
          { fetchCount: async () => ({ count: 7, capped: false }) },
          TEST_GRID_DEF,
          [],
        ),
        messages: {
          "no-rows": "Geen rye nie.",
          columns: "Kolomme",
          rows: "{count, plural, one {# ry} other {# rye}}",
          "select-all": "Kies alles",
          reset: "Herstel",
          "count-sources": { exact: "presiese telling" },
          "facet-notes": { following: "Tellings volg die filters." },
        },
      },
    );
    expect(html).toContain("Geen rye nie.");
    expect(html).toContain("Kolomme");
    expect(html).toContain("7 rye");
    expect(html).toContain("presiese telling");
    expect(html).toContain('aria-label="Kies alles"');
    expect(html).toContain("Herstel");
    expect(html).not.toContain("No rows match.");
    expect(html).not.toContain("Columns");
  });

  test("a nested provider keeps the locale and messages the outer one set", async () => {
    const html = await renderLoaded(
      <>
        <FormatProvider currency="EUR">
          <CountDisplay />
        </FormatProvider>
        <FormatProvider locale="en">
          <CountDisplay />
        </FormatProvider>
      </>,
      {
        source: withCount(1234),
        locale: "de-DE",
        messages: { "count-sources": { exact: "genau" } },
      },
    );
    expect(html).toContain("1.234 rows");
    expect(html.match(/genau/g)).toHaveLength(2);
    expect(html).toContain("1,234 rows");
  });

  test("a nested provider inherits the currency, and with none money is a plain two-digit number", async () => {
    const def: BaseGridDef = { ...TEST_GRID_DEF, totalFields: ["total"] };
    const totals = (sum: number) =>
      withTotals([{ field: "total", available: true, sum, rows: 1 }], def);
    const html = await renderLoaded(
      <>
        <FormatProvider locale="de-DE">
          <TotalFooter />
        </FormatProvider>
        <FormatProvider currency="JPY">
          <TotalFooter />
        </FormatProvider>
      </>,
      { def, source: totals(500), currency: "EUR" },
    );
    expect(html).toContain("5,00 €");
    expect(html).toContain("¥5");
    const plain = await renderLoaded(<TotalFooter />, {
      def,
      source: totals(123400),
    });
    expect(plain).toContain("1,234.00");
    expect(plain).not.toContain("$");
  });

  test("an override keeps the defaults it does not name", async () => {
    const html = await renderLoaded(<CountDisplay />, {
      source: withCount(7),
      messages: { "count-sources": { capped: "x" } },
    });
    expect(html).toContain("exact count");
  });
});

describe("the columns menu marks", () => {
  test("a sortable or filterable column says so beside its name", () => {
    const field = TEST_FIELDS[0];
    const both = renderToStaticMarkup(
      <ColumnMarks field={{ ...field, sortable: true }} filterable />,
    );
    expect(both).toContain('data-column-mark="sortable"');
    expect(both).toContain('data-column-mark="filterable"');
    expect(both).toContain(">Sorts<");
    expect(
      renderToStaticMarkup(<ColumnMarks field={field} filterable={false} />),
    ).toBe("");
  });
});

describe("the selection bar", () => {
  test("reads every-matching from core's selection store, and a row unticked ends it", async () => {
    const value = createFixtureValue();
    await loadValue(value);
    const ids = value.state.rows.getState().rows.map((row) => String(row.id));
    value.state.selection.selectMatching(ids);
    expect(renderValue(value, <DataGrid />)).toContain(
      'data-selection="matching"',
    );
    value.state.selection.change(ids.slice(1), ids.length);
    expect(renderValue(value, <DataGrid />)).not.toContain(
      'data-selection="matching"',
    );
  });
});

describe("the provider's page size", () => {
  test("defaults to core's DEFAULT_PAGE_SIZE", async () => {
    const limits: number[] = [];
    const memory = createMemoryDataSource(TEST_GRID_DEF, TEST_ROWS);
    const source: DataSource = {
      ...memory,
      fetchPage: async (query, limit, signal) => {
        limits.push(limit);
        return memory.fetchPage(query, limit, signal);
      },
    };
    const value = createFixtureValue({ source });
    await loadValue(value);
    expect(limits).toEqual([DEFAULT_PAGE_SIZE]);
  });
});

describe("a refusal after rows were shown", () => {
  const NOTE_REFUSED = {
    errors: { no_note: "This grid cannot filter by Note." },
  };

  function refusingNote(rows: GridRow[] = TEST_ROWS): DataSource {
    const source = createMemoryDataSource(TEST_GRID_DEF, rows);
    return {
      ...source,
      fetchPage: async (query, limit, signal) => {
        if (query.filters.some((filter) => filter.field === "note")) {
          throw new SourceError("no_note");
        }
        return source.fetchPage(query, limit, signal);
      },
    };
  }

  test("keeps the rows and says why in the status line, as an alert", async () => {
    const value = createFixtureValue({ source: refusingNote() });
    await loadValue(value);
    value.actions.dispatch({
      type: "setFilter",
      filter: { field: "note", op: "contains", value: "x" },
    });
    await loadValue(value);
    const html = renderValue(value, <DataGrid />, { messages: NOTE_REFUSED });
    expect(html).toContain('role="alert" data-feed-state="error"');
    expect(html).toContain("This grid cannot filter by Note.");
    expect(html).toContain('data-part="grid-scroller"');
    expect(html).not.toContain("qg-notice qg-notice-error");
  });

  test("on the board the count reads the board's refusal and never the table's rows", async () => {
    let pages = 0;
    const memory = createMemoryDataSource(TEST_GRID_DEF, TEST_ROWS);
    const source: DataSource = {
      ...memory,
      fetchPage: async (query, limit, signal) => {
        pages += 1;
        return memory.fetchPage(query, limit, signal);
      },
      fetchLaneRows: async () => {
        throw new SourceError("no_note");
      },
    };
    const value = createFixtureValue({ source, queryString: "layout=board" });
    const lanes = getLaneQueries(
      TEST_GRID_DEF,
      value.state.query.getQuery(),
      source,
    );
    const board = createBoardStore(TEST_GRID_DEF, source, lanes ?? new Map());
    board.subscribe(() => undefined);
    value.state.board.set(board);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(value.state.refusal.get()).toBe(true);
    expect(renderValue(value, <CountDisplay />)).toBe("");
    value.state.board.set(null);
    expect(renderValue(value, <CountDisplay />)).not.toBe("");
    expect(pages).toBe(0);
  });

  test("with no rows to keep, the notice takes their place", async () => {
    const html = await renderLoaded(<DataGrid />, {
      source: refusingNote(),
      queryString: "f.note.contains=x",
      messages: NOTE_REFUSED,
    });
    expect(html).toContain("qg-notice qg-notice-error");
  });
});
