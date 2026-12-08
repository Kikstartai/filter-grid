import { describe, expect, test } from "bun:test";
import * as React from "react";
import { Children, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  createBoardStore,
  DEFAULT_PAGE_SIZE,
  getLaneQueries,
  getField,
  listGridFilters,
  SourceError,
  type BaseFieldDef,
  getGridFilter,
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
  formatRows,
  type Format,
  type PartialMessages,
} from "@kikstart/filter-grid/messages";

import {
  FilterGridContext,
  type FilterGridContextValue,
} from "../provider/filter-grid-context.tsx";
import { CardList } from "./card-list.tsx";
import { ColumnMarks, ColumnsMenu } from "./columns-menu.tsx";
import { CombineToggle } from "./combine-toggle.tsx";
import { CountDisplay, TotalFooter } from "./count-display.tsx";
import { DataGrid } from "./data-grid.tsx";
import { FieldFilter } from "./field-filter.tsx";
import { ReasonDisplayContext } from "./field-frame.tsx";
import { TEST_GRID_DEF, TEST_ROWS } from "./fields.fixture.ts";
import { FilterBar } from "./filter-bar.tsx";
import { FilterPills } from "./filter-pills.tsx";
import { FilterSidebar, FilterSidebarToggle } from "./filter-sidebar.tsx";
import { SortMenu } from "./sort-menu.tsx";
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
import { FormatProvider } from "./messages.tsx";
import { StatusBoard } from "./status-board.tsx";

const noop = () => undefined;
const OWNER: BaseFieldDef = {
  key: "owner",
  label: "Owner",
  type: "enum",
  nullable: true,
  options: [{ value: "ann", label: "Ann" }],
};
const CUSTOMER_A = "00000000-0000-4000-8000-00000000000a";
const CUSTOMER_B = "00000000-0000-4000-8000-00000000000b";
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

function withCount(count: number): DataSource {
  return withSource({ fetchCount: async () => count });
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

function listDescendants(element: ShallowElement): ShallowElement[] {
  return listElements(element).flatMap((child) => [
    child,
    ...listDescendants(child),
  ]);
}

function findChild(element: ShallowElement, type: unknown): ShallowElement {
  const found = listDescendants(element).find((child) =>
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
    expect(html).toContain('data-status="loaded" data-value="6"');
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
    expect(html).toContain('data-status="loaded" data-value="6"');
    expect(html).not.toContain("columns-menu-trigger");
    expect(html.indexOf('data-part="grid-scroller"')).toBeLessThan(
      html.indexOf('data-part="grid-status"'),
    );
    expect(() => renderGrid(<DataGrid.Status />)).toThrow("DataGrid.Root");
  });

  test("DataGrid with a sort, a header filter and hidden columns", async () => {
    const value = createFixtureValue({ def: hideField(TEST_GRID_DEF, "note") });
    value.actions.dispatch({
      type: "setSort",
      field: "total",
      direction: "asc",
    });
    value.actions.dispatch({
      type: "setFilter",
      filter: { field: "status", op: "in", values: ["open"] },
    });
    await loadValue(value);
    const html = renderValue(value, <DataGrid />);
    expect(html).toContain('data-header-sort="total"');
    expect(html).toContain('data-sorted="asc"');
    expect(html).toContain('aria-label="Status options"');
    expect(html).toMatch(
      /<button(?=[^>]*data-header-menu="status")(?=[^>]*data-active="")/,
    );
    expect(html).toMatch(
      /data-header="note"[^>]*style="[^"]*display:var\(--qg-[\w-]+-note-d, none\)/,
    );
  });

  test("DataGrid states", async () => {
    expect(await renderLoaded(<DataGrid />, { rows: [] })).toContain(
      "No rows match.",
    );
    const pending = withSource({ fetchPage: () => new Promise(noop) });
    const loading = await renderLoaded(<DataGrid />, { source: pending });
    expect(loading).toContain(
      'class="qg-loading" role="status" aria-label="Loading…"',
    );
    expect(loading).not.toContain(">Loading…<");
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
    expect(html).toContain('data-status="loaded" data-value="6"');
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

  test("FilterBar with the search and the Sort button", () => {
    const def: BaseGridDef = { ...TEST_GRID_DEF, sorts: ["total"] };
    const html = renderGrid(<FilterBar />, { def });
    expect(html).toContain('role="group"');
    expect(html).toContain('placeholder="Search: Name"');
    expect(html).toContain('data-part="sort-button"');
  });

  test("the Sort button is absent on a board in manual order, and present in the table and the list", () => {
    const def: BaseGridDef = {
      ...TEST_GRID_DEF,
      sorts: ["total"],
      reorderField: "position",
    };
    const sortButton = (layout: string) =>
      renderGrid(<SortMenu />, { def, queryString: `layout=${layout}` });
    expect(sortButton("board")).not.toContain('data-part="sort-button"');
    expect(sortButton("table")).toContain('data-part="sort-button"');
    expect(sortButton("list")).toContain('data-part="sort-button"');
    const unordered = { ...def, reorderField: undefined };
    expect(
      renderGrid(<SortMenu />, {
        def: unordered,
        queryString: "layout=board",
      }),
    ).toContain('data-part="sort-button"');
  });

  test("a disabled control carries its reason", () => {
    const fixture = { queryString: "edit=1", editable: ["name"] };
    const html = renderGrid(<SortMenu />, fixture);
    expect(html).toMatch(
      /data-part="sort-button"[^>]*|disabled[^>]*data-part="sort-button"/,
    );
    expect(html).toContain(
      'aria-description="Leave Edit mode to change this."',
    );
    const filter = renderGrid(
      <ReasonDisplayContext value={true}>
        <FieldFilter field={fieldOf("note", TEST_GRID_DEF)} />
      </ReasonDisplayContext>,
      fixture,
    );
    expect(filter).toContain("data-field-reason");
    expect(filter).toMatch(
      /aria-description="Leave Edit mode to change this\."[^>]*data-filter="note\.op"/,
    );
  });

  test("a switch FieldFilter used alone is named by its own visible label", () => {
    const inStock = {
      key: "in_stock",
      label: "In stock only",
      type: "boolean",
    } as const;
    const def: BaseGridDef = {
      ...TEST_GRID_DEF,
      fields: [...TEST_GRID_DEF.fields, inStock],
      filters: [{ field: "in_stock", control: "switch" }],
    };
    const [filter] = listGridFilters(def);
    const html = renderGrid(<FieldFilter field={inStock} def={filter} />, {
      def,
    });
    expect(html).toMatch(
      /<label[^>]*class="qg-switch-row"[^>]*><bdi class="qg-filter-label">In stock only<\/bdi><button[^>]*role="switch"/,
    );
    expect(html).not.toContain('aria-label="In stock only"');
    expect(html.match(/In stock only/g)).toHaveLength(1);
  });

  test("a FieldFilter used alone shows its field's label", () => {
    const html = renderGrid(
      <FieldFilter field={fieldOf("note", TEST_GRID_DEF)} />,
    );
    expect(html).toContain('data-filter-label="note"');
  });

  test("each filter variant", () => {
    const status = fieldOf("status");
    const multiple = renderFiltered(<FieldFilter field={status} />, {
      field: "status",
      op: "in",
      values: ["open", "done"],
    });
    expect(multiple).toContain('aria-label="Status filter"');
    expect(multiple).toContain('aria-multiselectable="true"');
    const known = filtered({
      field: "customer",
      op: "in",
      values: [CUSTOMER_A, CUSTOMER_B],
    });
    known.actions.rememberLabel("customer", CUSTOMER_A, "Alpha");
    known.actions.rememberLabel("customer", CUSTOMER_B, "Beta");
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
      period: "last-7-days",
    });
    expect(preset).toContain("Last 7 days");
    expect(preset).toContain('data-filter="created_at.period"');
    expect(preset).toMatch(
      /data-option="last-7-days"[^>]*aria-selected="true"/,
    );
  });

  test("a date filter offers its def's periods in order, each under its message or its key", () => {
    const def: BaseGridDef = {
      ...FILTER_DEF,
      filters: [
        {
          field: "created_at",
          periods: [
            {
              key: "fy-to-date",
              unit: "year",
              from: 0,
              to: 0,
              untilToday: true,
            },
            "last-month",
            { key: "launch", first: "2026-04-01", last: "2026-06-30" },
          ],
        },
      ],
    };
    const html = renderGrid(
      <FieldFilter
        field={fieldOf("created_at")}
        def={getGridFilter(def, "created_at") ?? undefined}
      />,
      {
        def,
        messages: { periods: { "fy-to-date": "Financial year to date" } },
      },
    );
    expect(
      [...html.matchAll(/class="qg-period" data-option="([a-z-]+)"/g)].map(
        (match) => match[1],
      ),
    ).toEqual(["fy-to-date", "last-month", "launch"]);
    expect(html).toContain("<bdi>Financial year to date</bdi>");
    expect(html).toContain("<bdi>Last month</bdi>");
    expect(html).toContain("<bdi>launch</bdi>");
    expect(html).toMatch(/role="option"[^>]*tabindex="0"/);
  });

  test("a choice checklist offers Clear only while a value is ticked, named for its filter", () => {
    const status = fieldOf("status");
    const idle = renderGrid(<FieldFilter field={status} />, {
      def: FILTER_DEF,
    });
    expect(idle).not.toContain('data-filter="status.clear"');
    expect(idle).not.toContain('data-filter="status.op"');
    const ticked = renderFiltered(<FieldFilter field={status} />, {
      field: "status",
      op: "in",
      values: ["open"],
    });
    expect(ticked).toMatch(
      /<button[^>]*aria-label="Clear the Status filter"[^>]*data-filter="status.clear"/,
    );
    expect(ticked).toContain("<bdi>Clear</bdi>");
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
    const menu = findChild(renderFrame(value, "total"), "OpMenu");
    expect(menu.props.op).toBe("between");
    expect(menu.props.ops).toEqual([
      { op: "between", disabled: false, reason: null },
      { op: "gt", disabled: false, reason: null },
      {
        op: "not_between",
        disabled: true,
        reason: "Not available with the current query.",
      },
    ]);
    const total = fieldOf("total");
    const html = renderGrid(<FieldFilter field={total} />, {
      def: FILTER_DEF,
      source: withOps("total", ["between", "gt"]),
    });
    expect(html).toContain('aria-label="Total: between. Change the operator"');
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
    const select = findChild(renderFrame(value, "note"), "OpMenu");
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
    const select = findChild(renderFrame(value, "total"), "OpMenu");
    choose(select, "gt");
    expect(listFieldFilters(value, "total")).toEqual([
      { field: "total", op: "gt", value: "5" },
    ]);
    choose(select, "not_between");
    expect(listFieldFilters(value, "total")).toEqual([
      { field: "total", op: "not_between", min: "5", max: "9" },
    ]);
  });

  test("the list editor is a checkbox list over options and a lookup over anything else", () => {
    const options = renderFiltered(<FieldFilter field={fieldOf("status")} />, {
      field: "status",
      op: "in",
      values: ["open"],
    });
    expect(options).toContain('data-type="choice"');
    expect(options).toMatch(/data-filter="status"[^>]*role="listbox"/);
    expect(options).toMatch(/data-option="open"[^>]*aria-selected="true"/);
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
    expect(html).toMatch(/data-option="_empty"[^>]*aria-selected="true"/);
    expect(html).toContain(">(blank)<");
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

  test("FilterPills reads one pill per field, each value once", () => {
    const html = renderGrid(<FilterPills />, {
      queryString: "f.status.in=open&f.status.in=done",
    });
    expect(html).toContain("Status: Open, Done");
    expect(html).toContain('aria-label="Clear the Status filter"');
    expect(html).toContain('data-pill-remove="status"');
  });

  test("FilterSidebar", () => {
    const html = renderGrid(
      <FilterSidebar>
        <FilterSidebarToggle />
      </FilterSidebar>,
      { queryString: "f.status.in=open&f.region.in=north" },
    );
    expect(html).toContain('data-part="filter-sidebar-trigger"');
    expect(html).toContain('data-sidebar-active="2"');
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
    const large = await renderLoaded(<CountDisplay />, {
      source: withCount(20000),
    });
    expect(large).toContain("20,000 rows");
    expect(large).not.toContain("+");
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
    expect(live).not.toContain("avg");
    expect(live).not.toContain("average");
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
    expect(html).toMatch(
      /data-part="grid-total-caption".*display:var\(--qg-things-total-h, none\).*Total sum/,
    );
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
    expect(refused).toMatch(
      /display:var\(--qg-things-total-h, none\).*?data-total-reason="true">Too many<.*No total for this filter\.<\/bdi><bdi class="qg-muted" data-total-reason="true">Too many</,
    );
    expect(refused).toContain('aria-description="Too many"');
    const pending = renderGrid(<DataGrid />, { def });
    expect(pending).toContain('data-total="loading"');
    const hiddenValue = createFixtureValue({
      def: hideField(def, "total"),
      source: live,
    });
    await loadValue(hiddenValue);
    const hidden = renderValue(hiddenValue, <DataGrid />);
    expect(hidden).toMatch(
      /data-part="grid-total-caption".*display:var\(--qg-things-total-h, flex\).*Total sum.*1,234\.56/,
    );
    expect(await renderLoaded(<DataGrid />)).not.toContain("grid-totals");
  });
});

function hideField(def: BaseGridDef, key: string): BaseGridDef {
  return {
    ...def,
    fields: def.fields.map((field) =>
      field.key === key ? { ...field, hidden: true } : field,
    ),
  };
}

describe("messages", () => {
  test("plurals follow the locale's rules, not an English ternary", () => {
    expect(formatRows(formatIn("en"), 1)).toBe("1 row");
    expect(formatRows(formatIn("en"), 0)).toBe("0 rows");
    expect(formatRows(formatIn("de-DE"), 620000)).toBe("620.000 rows");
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
        fetchCount: async () => 620000,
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
        <FilterPills />
      </>,
      {
        queryString: "f.status.in=open",
        source: withSource({ fetchCount: async () => 7 }, TEST_GRID_DEF, []),
        messages: {
          "no-rows": "Geen rye nie.",
          columns: "Kolomme",
          rows: "{count, plural, one {# ry} other {# rye}}",
          "select-all": "Kies alles",
          "clear-filters": "Herstel",
        },
      },
    );
    expect(html).toContain("Geen rye nie.");
    expect(html).toContain("Kolomme");
    expect(html).toContain("7 rye");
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
        messages: { rows: "{count, plural, one {# Zeile} other {# Zeilen}}" },
      },
    );
    expect(html).toContain("1.234 Zeilen");
    expect(html).toContain("1,234 Zeilen");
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
      messages: { "count-unavailable": "x" },
    });
    expect(html).toContain("7 rows");
  });
});

describe("the columns menu marks", () => {
  test("a sortable or filterable column says so beside its name", () => {
    const both = renderToStaticMarkup(<ColumnMarks sortable filterable />);
    expect(both).toContain('data-column-mark="sortable"');
    expect(both).toContain('data-column-mark="filterable"');
    expect(both).toContain(">Sorts<");
    expect(
      renderToStaticMarkup(<ColumnMarks sortable={false} filterable={false} />),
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

  test("a later page that fails offers Load more again, and a refused first page does not", async () => {
    const memory = createMemoryDataSource(TEST_GRID_DEF, TEST_ROWS);
    const value = createFixtureValue({
      source: {
        ...memory,
        fetchPage: async (query, _limit, signal) => {
          if (query.cursor) {
            throw new SourceError("no_note");
          }
          return memory.fetchPage(query, 2, signal);
        },
      },
    });
    await loadValue(value);
    value.actions.loadMore();
    await loadValue(value);
    const html = renderValue(value, <DataGrid />, { messages: NOTE_REFUSED });
    expect(html).toContain("This grid cannot filter by Note.");
    expect(html).toContain("data-feed-retry");
    const refused = createFixtureValue({ source: refusingNote() });
    await loadValue(refused);
    refused.actions.dispatch({
      type: "setFilter",
      filter: { field: "note", op: "contains", value: "x" },
    });
    await loadValue(refused);
    expect(
      renderValue(refused, <DataGrid />, { messages: NOTE_REFUSED }),
    ).not.toContain("data-feed-retry");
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

describe("the layout switch's onLayoutChange", () => {
  const LAYOUTS = [
    { layout: "table" as const, label: "Table" },
    { layout: "list" as const, label: "List" },
    { layout: "board" as const, label: "Board" },
  ];

  function runPick(fixture: GridFixture, layout: string) {
    const value = createFixtureValue(fixture);
    const calls: string[] = [];
    const control = renderShallow(
      <LayoutSwitch
        layouts={LAYOUTS}
        onLayoutChange={(next) => calls.push(next)}
      />,
      value,
    );
    (control.props.onValueChange as (next: string | null) => void)(layout);
    return { calls, layout: value.state.query.getLayout() };
  }

  test("picking a layout sets it and calls onLayoutChange once with it", () => {
    expect(runPick({}, "list")).toEqual({ calls: ["list"], layout: "list" });
  });

  test("picking the current layout does not call it", () => {
    expect(runPick({ queryString: "layout=board" }, "board")).toEqual({
      calls: [],
      layout: "board",
    });
  });

  test("a pick Edit mode refuses does not call it", () => {
    expect(
      runPick({ queryString: "edit=1", editable: ["name"] }, "list"),
    ).toEqual({ calls: [], layout: "table" });
  });

  test("a layout set through the store or a navigation does not call it", () => {
    const value = createFixtureValue();
    const calls: string[] = [];
    renderShallow(
      <LayoutSwitch
        layouts={LAYOUTS}
        onLayoutChange={(next) => calls.push(next)}
      />,
      value,
    );
    const { query } = value.state;
    query.setLayout("board");
    query.replace(query.getQuery(), "list");
    value.actions.setLayout("table");
    expect(query.getLayout()).toBe("table");
    expect(calls).toEqual([]);
  });
});
