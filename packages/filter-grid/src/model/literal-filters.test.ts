import {
  afterEach,
  beforeEach,
  describe,
  expect,
  setSystemTime,
  test,
} from "bun:test";

import { listFilterChips } from "./chips.ts";
import {
  DATE_PRESETS,
  resolvePresetDays,
  type DatePreset,
} from "./date-presets.ts";
import { canExpandNoneOf, expandNoneOf } from "./filter-values.ts";
import { getField, type BaseGridDef, type GridRow } from "./grid-def.ts";
import type { Filter, QueryState } from "./query-state.ts";
import {
  TEST_DEF,
  TEST_FORMAT,
  listAvailableFields,
} from "./grid-def.fixture.ts";
import { listGridCapabilities } from "./capabilities.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";
import { isLiteralOp } from "./operators.ts";
import {
  applyAction,
  defaultQuery,
  listAvailability,
} from "./query-actions.ts";
import { toLiteralQuery } from "./literal-filters.ts";
import { withLiteralFilters } from "./literal-source.ts";
import { createQueryStore } from "./query-store.ts";
import { decodeQuery, encodeQuery } from "./query-url.ts";
import { addDays, getZoneDay, toZoneStart } from "./time-zone.ts";
import {
  validateFilterCount,
  validateFilterOps,
  validateQueryValues,
} from "./query-validate.ts";

const BASE = defaultQuery(TEST_DEF);
const STATUS = getField(TEST_DEF, "status")!;
const NAME = getField(TEST_DEF, "name")!;
const NOW = new Date(2026, 10, 15, 14, 30);
const signal = new AbortController().signal;

const WIDE: BaseGridDef = {
  ...TEST_DEF,
  fields: TEST_DEF.fields.map((field) =>
    field.key === "region"
      ? {
          ...field,
          nullable: true,
          options: [
            { value: "north", label: "North" },
            { value: "south", label: "South" },
            { value: "east", label: "East" },
          ],
        }
      : field,
  ),
};

const NOT_OPEN: Filter = { field: "status", op: "none_of", values: ["open"] };

function indexed(def: BaseGridDef) {
  return withLiteralFilters(def, {
    ...createMemoryDataSource(def, []),
    capabilities: listGridCapabilities(def),
  }).capabilities;
}

describe("none of", () => {
  test("only a field with a fixed list of values is resolved in the browser", () => {
    expect(isLiteralOp(STATUS, "none_of")).toBe(true);
    expect(isLiteralOp(STATUS, "in")).toBe(false);
    expect(
      isLiteralOp(
        { ...STATUS, type: "boolean", options: undefined },
        "none_of",
      ),
    ).toBe(true);
    expect(isLiteralOp(NAME, "none_of")).toBe(false);
    expect(
      isLiteralOp(
        {
          key: "owner",
          label: "Owner",
          type: "id",
          lookup: { labelField: "name" },
        },
        "none_of",
      ),
    ).toBe(false);
    expect(
      isLiteralOp({ key: "tags", label: "Tags", type: "array" }, "none_of"),
    ).toBe(false);
  });

  test("it expands to the remaining values, and to blank on a nullable field", () => {
    expect(expandNoneOf(STATUS, NOT_OPEN)).toEqual({
      field: "status",
      op: "in",
      values: ["done"],
    });
    expect(
      expandNoneOf(getField(WIDE, "region")!, {
        field: "region",
        op: "none_of",
        values: ["north"],
      }),
    ).toEqual({
      field: "region",
      op: "in",
      values: ["south", "east", null],
    });
  });

  test("it is refused when nothing remains or more than the cap would", () => {
    const excluding = (values: string[]) =>
      ({ field: "status", op: "none_of", values }) as const;
    expect(canExpandNoneOf(STATUS, excluding(["open", "done"]))).toBe(false);
    expect(canExpandNoneOf({ ...STATUS, maxValues: 1 }, NOT_OPEN)).toBe(true);
    const many = {
      ...STATUS,
      maxValues: 2,
      options: ["a", "b", "c", "d"].map((value) => ({ value, label: value })),
    };
    expect(canExpandNoneOf(many, excluding(["a"]))).toBe(false);
    expect(canExpandNoneOf(many, excluding(["a", "b"]))).toBe(true);
  });

  test("the query keeps the intent, and the resolved query holds plain values", () => {
    const query: QueryState = { ...BASE, filters: [NOT_OPEN] };
    expect(toLiteralQuery(TEST_DEF, query, null).filters).toEqual([
      { field: "status", op: "in", values: ["done"] },
    ]);
    expect(toLiteralQuery(TEST_DEF, BASE, null)).toBe(BASE);
    expect(validateFilterOps(TEST_DEF, query)).toEqual({
      code: "literal_required",
      params: { field: "status", op: "none_of" },
    });
    const literal = toLiteralQuery(TEST_DEF, query, null);
    expect(validateFilterOps(TEST_DEF, literal)).toBeNull();
    expect(validateQueryValues(TEST_DEF, literal)).toBeNull();
  });

  test("the URL keeps the intent and a new option joins the expansion", () => {
    const query: QueryState = { ...BASE, filters: [NOT_OPEN] };
    const params = encodeQuery(TEST_DEF, query);
    expect(params.getAll("f.status.none_of")).toEqual(["open"]);
    const decoded = decodeQuery(TEST_DEF, params);
    expect(decoded.filters).toEqual([NOT_OPEN]);
    const grown: BaseGridDef = {
      ...TEST_DEF,
      fields: TEST_DEF.fields.map((field) =>
        field.key === "status"
          ? {
              ...field,
              options: [
                ...(field.options ?? []),
                { value: "held", label: "Held" },
              ],
            }
          : field,
      ),
    };
    expect(toLiteralQuery(grown, decoded, null).filters).toEqual([
      { field: "status", op: "in", values: ["done", "held"] },
    ]);
  });

  test("it is available where the remaining values run, however many remain, and the store keeps the intent", () => {
    const capabilities = indexed(TEST_DEF);
    const context = capabilities;
    expect(
      listAvailableFields(listAvailability(TEST_DEF, BASE, context), "none_of"),
    ).toEqual(["id", "status", "region"]);
    expect(
      listAvailableFields(
        listAvailability(WIDE, BASE, indexed(WIDE)),
        "none_of",
      ),
    ).toEqual(["id", "status", "region"]);
    const store = createQueryStore(TEST_DEF, capabilities, BASE);
    store.dispatch({ type: "setFilter", filter: NOT_OPEN });
    expect(store.getQuery().filters).toEqual([NOT_OPEN]);
    store.dispatch({
      type: "setFilter",
      filter: { field: "status", op: "none_of", values: ["open", "done"] },
    });
    expect(store.getQuery().filters).toEqual([NOT_OPEN]);
  });

  test("the chip names the excluded values and removes one by its value", () => {
    const [chip] = listFilterChips(
      TEST_DEF,
      { ...BASE, filters: [NOT_OPEN] },
      TEST_FORMAT,
    );
    expect(chip).toMatchObject({
      id: "filter:status:none_of",
      type: "filter",
      op: "none_of",
      values: [
        {
          value: "open",
          text: "Open",
          clear: {
            type: "removeFilterValue",
            field: "status",
            at: 0,
            value: "open",
          },
        },
      ],
    });
  });

  test("the in-memory source answers the remaining values", async () => {
    const rows: GridRow[] = [
      { id: "a", status: "open" },
      { id: "b", status: "done" },
    ];
    const source = createMemoryDataSource(TEST_DEF, rows);
    const page = await source.fetchPage(
      { ...BASE, filters: [NOT_OPEN] },
      10,
      signal,
    );
    expect(page.rows.map((row) => row.id)).toEqual(["b"]);
  });
});

describe("date presets", () => {
  beforeEach(() => {
    setSystemTime(NOW);
  });

  afterEach(() => {
    setSystemTime();
  });

  const inPeriod = (field: string, preset: DatePreset): Filter => ({
    field,
    op: "in_period",
    preset,
  });

  test("the URL stores the name and the bounds are resolved when the query runs", () => {
    for (const preset of DATE_PRESETS) {
      const query: QueryState = {
        ...BASE,
        filters: [inPeriod("created_at", preset)],
      };
      const params = encodeQuery(TEST_DEF, query);
      expect(params.get("f.created_at.in_period")).toBe(preset);
      expect(decodeQuery(TEST_DEF, params).filters).toEqual(query.filters);
      const literal = toLiteralQuery(TEST_DEF, query, NOW);
      const { first, last } = resolvePresetDays(preset, getZoneDay(NOW, "UTC"));
      expect(literal.filters).toEqual([
        {
          field: "created_at",
          op: "between",
          min: toZoneStart(first, "UTC"),
          max: toZoneStart(addDays(last, 1), "UTC"),
          maxOpen: true,
        },
      ]);
      expect(validateFilterOps(TEST_DEF, query)).toEqual({
        code: "literal_required",
        params: { field: "created_at", op: "in_period" },
      });
      expect(validateFilterOps(TEST_DEF, literal)).toBeNull();
      expect(validateQueryValues(TEST_DEF, literal)).toBeNull();
    }
  });

  test("an unknown period name is dropped from the URL", () => {
    expect(
      decodeQuery(TEST_DEF, new URLSearchParams("f.created_at.in_period=soon"))
        .filters,
    ).toEqual([]);
    expect(
      decodeQuery(TEST_DEF, new URLSearchParams("f.total.gte=5")).filters,
    ).toEqual([{ field: "total", op: "gte", value: "5" }]);
  });

  test("a period on a field that is no date is never resolved", () => {
    const onTotal: QueryState = {
      ...BASE,
      filters: [inPeriod("total", "today")],
    };
    expect(toLiteralQuery(TEST_DEF, onTotal, NOW).filters).toEqual(
      onTotal.filters,
    );
    expect(validateQueryValues(TEST_DEF, onTotal)).toEqual({
      code: "invalid_op",
      params: { field: "total", op: "in_period" },
    });
  });

  test("the action sets a preset, the chip carries its name, and the source resolves it at fetch time", async () => {
    const rows: GridRow[] = [
      { id: "old", created_at: new Date(2026, 10, 1, 9).toISOString() },
      { id: "new", created_at: new Date(2026, 10, 12, 9).toISOString() },
    ];
    const source = createMemoryDataSource(TEST_DEF, rows);
    const context = source.capabilities;
    const query = applyAction(
      TEST_DEF,
      BASE,
      { type: "setFilter", filter: inPeriod("created_at", "last-7-days") },
      context,
    );
    expect(query.filters).toEqual([inPeriod("created_at", "last-7-days")]);
    const chip = listFilterChips(TEST_DEF, query, TEST_FORMAT).find(
      (item) => item.type === "filter",
    );
    expect(chip).toMatchObject({
      op: "in_period",
      preset: "last-7-days",
      operands: [],
    });
    const page = await source.fetchPage(query, 10, signal);
    expect(page.rows.map((row) => row.id)).toEqual(["new"]);
    const month = await source.fetchCount(
      { ...query, filters: [inPeriod("created_at", "this-month")] },
      signal,
    );
    expect(month).toBe(2);
  });

  test("the resolved parts keep their identity from one fetch to the next", async () => {
    const seen: QueryState[] = [];
    const inner = createMemoryDataSource(TEST_DEF, []);
    const source = withLiteralFilters(TEST_DEF, {
      ...inner,
      fetchPage: async (query) => {
        seen.push(query);
        return { rows: [], nextCursor: null };
      },
    });
    const query: QueryState = {
      ...BASE,
      filters: [NOT_OPEN, inPeriod("created_at", "today")],
    };
    await source.fetchPage(query, 10, signal);
    await source.fetchPage({ ...query, cursor: "10" }, 10, signal);
    expect(seen[0].filters).toBe(seen[1].filters);
    expect(seen[0].filters.map((filter) => filter.op)).toEqual([
      "in",
      "between",
    ]);
    expect(seen[1].cursor).toBe("10");
    await source.fetchPage(BASE, 10, signal);
    expect(seen[2]).toBe(BASE);
  });
});

describe("a day on a datetime", () => {
  const ZONE = "Africa/Johannesburg";
  const START = "2026-03-03T00:00:00+02:00";
  const NEXT = "2026-03-04T00:00:00+02:00";
  const DUE_DEF: BaseGridDef = {
    ...TEST_DEF,
    fields: [...TEST_DEF.fields, { key: "due", label: "Due", type: "date" }],
    filters: [...(TEST_DEF.filters ?? []), "due"],
  };
  const resolve = (filter: Filter, zone = ZONE) =>
    toLiteralQuery(DUE_DEF, { ...BASE, filters: [filter] }, NOW, zone)
      .filters[0];

  test("a wall time with no offset is a time in the grid's zone, and one with an offset is left alone", () => {
    expect(
      resolve({ field: "created_at", op: "gt", value: "2026-03-03T10:30" }),
    ).toEqual({
      field: "created_at",
      op: "gt",
      value: "2026-03-03T10:30:00+02:00",
    });
    expect(
      resolve({
        field: "created_at",
        op: "between",
        min: "2026-03-03T10:30:15.25",
        max: null,
      }),
    ).toEqual({
      field: "created_at",
      op: "between",
      min: "2026-03-03T10:30:15.25+02:00",
      max: null,
    });
    expect(
      resolve(
        { field: "created_at", op: "lt", value: "2026-07-01T12:00:00" },
        "Europe/London",
      ),
    ).toEqual({
      field: "created_at",
      op: "lt",
      value: "2026-07-01T12:00:00+01:00",
    });
    const offset = {
      field: "created_at",
      op: "gt",
      value: "2026-03-03T10:30:00Z",
    } as const;
    expect(resolve(offset)).toEqual(offset);
  });

  test("is the grid zone's calendar day, from its start up to the next day's start", () => {
    const day = "2026-03-03";
    const on = { field: "created_at", op: "eq", value: day } as const;
    expect(resolve(on)).toEqual({
      field: "created_at",
      op: "between",
      min: START,
      max: NEXT,
      maxOpen: true,
    });
    expect(resolve({ ...on, op: "neq" })).toEqual({
      field: "created_at",
      op: "not_between",
      min: START,
      max: NEXT,
      maxOpen: true,
    });
    expect(resolve({ ...on, op: "gt" })).toEqual({
      field: "created_at",
      op: "gte",
      value: NEXT,
    });
    expect(resolve({ ...on, op: "gte" })).toEqual({
      field: "created_at",
      op: "gte",
      value: START,
    });
    expect(resolve({ ...on, op: "lt" })).toEqual({
      field: "created_at",
      op: "lt",
      value: START,
    });
    expect(resolve({ ...on, op: "lte" })).toEqual({
      field: "created_at",
      op: "lt",
      value: NEXT,
    });
  });

  test("a range of days, or one end of one, keeps its open end", () => {
    expect(
      resolve({
        field: "created_at",
        op: "between",
        min: "2026-03-03",
        max: "2026-03-09",
      }),
    ).toEqual({
      field: "created_at",
      op: "between",
      min: START,
      max: "2026-03-10T00:00:00+02:00",
      maxOpen: true,
    });
    expect(
      resolve({
        field: "created_at",
        op: "between",
        min: "2026-03-03",
        max: null,
      }),
    ).toEqual({ field: "created_at", op: "between", min: START, max: null });
    expect(
      resolve({
        field: "created_at",
        op: "not_between",
        min: null,
        max: "2026-03-03",
      }),
    ).toEqual({
      field: "created_at",
      op: "not_between",
      min: null,
      max: NEXT,
      maxOpen: true,
    });
  });

  test("a daylight saving day in New York is 23 hours long", () => {
    expect(
      resolve(
        { field: "created_at", op: "eq", value: "2026-03-08" },
        "America/New_York",
      ),
    ).toEqual({
      field: "created_at",
      op: "between",
      min: "2026-03-08T00:00:00-05:00",
      max: "2026-03-09T00:00:00-04:00",
      maxOpen: true,
    });
  });

  test("an instant on a datetime and a day on a date field are left as they are", () => {
    const instant = {
      field: "created_at",
      op: "gt",
      value: "2026-03-03T10:00:00Z",
    } as const;
    expect(resolve(instant)).toBe(instant);
    const due = { field: "due", op: "eq", value: "2026-03-03" } as const;
    expect(resolve(due)).toBe(due);
  });

  test("the memory source in Johannesburg keeps a row from half past midnight and drops one from the next local day", async () => {
    const rows: GridRow[] = [
      { id: "early", created_at: "2026-03-02T22:30:00Z" },
      { id: "late", created_at: "2026-03-03T21:59:59Z" },
      { id: "next", created_at: "2026-03-03T22:00:00Z" },
      { id: "before", created_at: "2026-03-02T21:59:59Z" },
    ];
    const source = createMemoryDataSource(TEST_DEF, rows, { timeZone: ZONE });
    const page = await source.fetchPage(
      {
        ...BASE,
        filters: [{ field: "created_at", op: "eq", value: "2026-03-03" }],
      },
      10,
      signal,
    );
    expect(page.rows.map((row) => row.id).sort()).toEqual(["early", "late"]);
  });

  test("the URL keeps the day, not the instants", () => {
    const query: QueryState = {
      ...BASE,
      filters: [{ field: "created_at", op: "eq", value: "2026-03-03" }],
    };
    expect(encodeQuery(TEST_DEF, query).get("f.created_at.eq")).toBe(
      "2026-03-03",
    );
  });
});

describe("several bound filters", () => {
  const source = createMemoryDataSource(TEST_DEF, []);
  const context = source.capabilities;

  test("a bound filter is set per field and cleared per field", () => {
    const one = applyAction(
      TEST_DEF,
      BASE,
      {
        type: "setFilter",
        filter: { field: "total", op: "between", min: "1", max: "9" },
      },
      context,
    );
    const two = applyAction(
      TEST_DEF,
      one,
      {
        type: "setFilter",
        filter: { field: "number", op: "gte", value: "5" },
      },
      context,
    );
    expect(two.filters.map((filter) => filter.field)).toEqual([
      "total",
      "number",
    ]);
    const replaced = applyAction(
      TEST_DEF,
      two,
      {
        type: "setFilter",
        filter: { field: "total", op: "gte", value: "2" },
      },
      context,
    );
    expect(replaced.filters).toEqual([
      { field: "total", op: "gte", value: "2" },
      { field: "number", op: "gte", value: "5" },
    ]);
    const cleared = applyAction(
      TEST_DEF,
      two,
      { type: "removeFilter", field: "total" },
      context,
    );
    expect(cleared.filters.map((filter) => filter.field)).toEqual(["number"]);
    expect(
      applyAction(
        TEST_DEF,
        cleared,
        { type: "removeFilter", field: "number" },
        context,
      ).filters,
    ).toEqual([]);
  });

  test("the same field takes several filters, up to the cap", () => {
    const first: Filter = {
      field: "total",
      op: "gte",
      value: "1",
    };
    const second: Filter = {
      field: "total",
      op: "not_between",
      min: "5",
      max: "9",
    };
    const both = applyAction(
      TEST_DEF,
      applyAction(
        TEST_DEF,
        BASE,
        { type: "setFilter", filter: first },
        context,
      ),
      { type: "setFilter", filter: second, at: 1 },
      context,
    );
    expect(both.filters).toEqual([first, second]);
    expect(validateQueryValues(TEST_DEF, both)).toBeNull();
    expect(
      validateFilterCount({
        ...BASE,
        filters: Array.from({ length: 21 }, () => first),
      }),
    ).toEqual({ code: "too_many_filters", params: { max: 20 } });
  });
});
