import { describe, expect, test } from "bun:test";

import { listFilterChips } from "./chips.ts";
import type { FilterOp } from "./operators.ts";
import type { QueryState } from "./query-state.ts";
import {
  listAllowedOps,
  listFilterFields,
  type DataSourceCapabilities,
} from "./capabilities.ts";
import {
  TEST_DEF,
  TEST_SEARCH_FIELDS,
  UNTIERED,
  listAvailableFields,
  TEST_FORMAT,
} from "./grid-def.fixture.ts";
import { listGridCapabilities } from "./capabilities.ts";
import {
  applyAction,
  defaultQuery,
  enumerateReachableStates,
  explainUnavailable,
  listAvailability,
  type QueryAction,
} from "./query-actions.ts";
import { createQueryStore, resolveHistoryWrite } from "./query-store.ts";
import { decodeQuery, encodeQuery, listQueryKeys } from "./query-url.ts";
import { validateQueryValues } from "./query-validate.ts";

const BASE = defaultQuery(TEST_DEF);
const BOUND_OPS: FilterOp[] = [
  "eq",
  "neq",
  "gt",
  "gte",
  "lt",
  "lte",
  "between",
  "not_between",
];

const SERVER: DataSourceCapabilities = {
  ...UNTIERED,
  holdsAllRows: false,
  allows: (query) =>
    query.filters.every(
      (filter) =>
        filter.field === "status" &&
        filter.op === "in" &&
        "values" in filter &&
        filter.values.length === 1,
    ),
  filterOps: {
    status: ["in"],
    region: ["in"],
    created_at: ["between"],
    total: ["between"],
  },
  sortFields: ["created_at", "total"],
  searchFields: TEST_SEARCH_FIELDS,
};
const CAPPED: DataSourceCapabilities = SERVER;
const MEMORY: DataSourceCapabilities = listGridCapabilities(TEST_DEF, true);

describe("filter operators", () => {
  const opsOf = (capabilities: DataSourceCapabilities) =>
    Object.fromEntries(
      listFilterFields(TEST_DEF, capabilities).map((field) => [
        field.key,
        listAllowedOps(capabilities, field.key),
      ]),
    );

  test("on a server grid the allowed filters are the ones the capabilities name", () => {
    expect(opsOf(SERVER)).toEqual({
      created_at: ["between"],
      total: ["between"],
      status: ["in"],
      region: ["in"],
    });
    expect(opsOf({ ...SERVER, filterOps: { name: ["eq"] } })).toEqual({
      name: ["eq"],
    });
  });

  test("a list of keys picks the filters and their order, skipping a field with none", () => {
    expect(
      listFilterFields(TEST_DEF, SERVER, ["region", "note", "status"]).map(
        (field) => field.key,
      ),
    ).toEqual(["region", "status"]);
  });

  test("on a client grid every field is filterable, by its type and options", () => {
    const text: FilterOp[] = [
      "eq",
      "neq",
      "contains",
      "not_contains",
      "starts_with",
      "ends_with",
    ];
    expect(opsOf(listGridCapabilities(TEST_DEF, true))).toEqual({
      id: ["in"],
      number: BOUND_OPS,
      created_at: ["between", "gte", "lte"],
      total: BOUND_OPS,
      status: ["in"],
      region: ["in"],
      name: text,
      note: [...text, "blank", "not_blank"],
    });
  });
});

describe("actions", () => {
  test("an action the capabilities refuse leaves the query alone", () => {
    expect(
      applyAction(
        TEST_DEF,
        BASE,
        {
          type: "setFilter",
          filter: { field: "region", op: "in", values: ["north"] },
        },
        CAPPED,
      ),
    ).toBe(BASE);
  });

  test("a list takes several values, without duplicates", () => {
    const set = applyAction(
      TEST_DEF,
      BASE,
      {
        type: "setFilter",
        filter: {
          field: "status",
          op: "in",
          values: ["open", "done", "open"],
        },
      },
      MEMORY,
    );
    expect(set.filters).toEqual([
      { field: "status", op: "in", values: ["open", "done"] },
    ]);
    const one = applyAction(
      TEST_DEF,
      set,
      { type: "removeFilterValue", field: "status", at: 0, value: "open" },
      MEMORY,
    );
    expect(one.filters).toEqual([
      { field: "status", op: "in", values: ["done"] },
    ]);
    const none = applyAction(
      TEST_DEF,
      one,
      { type: "removeFilterValue", field: "status", at: 0, value: "done" },
      MEMORY,
    );
    expect(none.filters).toEqual([]);
  });

  test("a value list past the field's cap is not applied", () => {
    const capped = {
      ...TEST_DEF,
      fields: TEST_DEF.fields.map((field) =>
        field.key === "status" ? { ...field, maxValues: 1 } : field,
      ),
    };
    const context: DataSourceCapabilities = listGridCapabilities(capped, true);
    expect(
      applyAction(
        capped,
        BASE,
        {
          type: "setFilter",
          filter: { field: "status", op: "in", values: ["open", "done"] },
        },
        context,
      ),
    ).toBe(BASE);
    expect(
      applyAction(
        capped,
        BASE,
        {
          type: "setFilter",
          filter: { field: "status", op: "in", values: ["open"] },
        },
        context,
      ).filters,
    ).toEqual([{ field: "status", op: "in", values: ["open"] }]);
  });

  test("an empty value list clears the field", () => {
    const set: QueryState = {
      ...BASE,
      filters: [{ field: "status", op: "in", values: ["open"] }],
    };
    expect(
      applyAction(
        TEST_DEF,
        set,
        {
          type: "setFilter",
          filter: { field: "status", op: "in", values: [] },
        },
        MEMORY,
      ).filters,
    ).toEqual([]);
  });

  test("any of is allowed only where the capabilities answer it", () => {
    const capped = listAvailability(TEST_DEF, BASE, CAPPED);
    expect(listAvailableFields(capped, "in")).toEqual(["status"]);
    const memory = listAvailability(TEST_DEF, BASE, MEMORY);
    expect(listAvailableFields(memory, "in")).toEqual([
      "id",
      "status",
      "region",
    ]);
  });

  test("setting the search keeps the sort", () => {
    const byTotal: QueryState = {
      ...BASE,
      sort: [{ field: "total", direction: "asc" }],
    };
    const action = { type: "setSearch", value: "abc" } as const;
    expect(applyAction(TEST_DEF, byTotal, action, MEMORY).sort).toEqual(
      byTotal.sort,
    );
  });
});

describe("the reason a control is unavailable", () => {
  const byTotal: QueryState = {
    ...BASE,
    filters: [{ field: "status", op: "in", values: ["open"] }],
    sort: [{ field: "total", direction: "desc" }],
  };

  test("it is a code with the field and operator, never a sentence", () => {
    expect(
      explainUnavailable(byTotal, {
        type: "filter",
        field: "region",
        op: "in",
      }),
    ).toEqual({ code: "unavailable", field: "region", op: "in" });
    expect(
      explainUnavailable(byTotal, { type: "sort", field: "name" }),
    ).toEqual({ code: "unavailable", field: "name", op: null });
    expect(explainUnavailable(byTotal, { type: "search" }).code).toBe(
      "unavailable",
    );
  });
});

describe("the memory source", () => {
  test("every field is a filter and a sort, in any combination", () => {
    const busy: QueryState = {
      ...BASE,
      filters: [
        { field: "status", op: "in", values: ["open", "done"] },
        { field: "region", op: "in", values: ["north"] },
        { field: "total", op: "gte", value: "1" },
      ],
      search: "abc",
      sort: [{ field: "name", direction: "asc" }],
    };
    expect(MEMORY.allows(busy)).toBe(true);
    const availability = listAvailability(TEST_DEF, busy, MEMORY);
    expect(listAvailableFields(availability, "in")).toEqual([
      "id",
      "status",
      "region",
    ]);
    expect(listAvailableFields(availability, "between")).toEqual([
      "number",
      "created_at",
      "total",
    ]);
    expect(listAvailableFields(availability, "contains")).toEqual([
      "name",
      "note",
    ]);
    expect(availability.sorts).toEqual(
      TEST_DEF.fields.map((field) => field.key),
    );
    expect(availability.search).toBe(true);
  });

  test("no search fields means no search", () => {
    const bare = listGridCapabilities(
      { ...TEST_DEF, searchFields: undefined },
      true,
    );
    expect(bare.allows({ ...BASE, search: "abc" })).toBe(false);
    expect(bare.searchFields).toEqual([]);
  });

  test("every reachable state is answerable, with several bounds included", () => {
    const keys = ["status", "total", "created_at"];
    const small = {
      ...TEST_DEF,
      searchFields: [],
      fields: TEST_DEF.fields.filter((field) => keys.includes(field.key)),
    };
    const context = listGridCapabilities(small, true);
    const states = enumerateReachableStates(small, context);
    expect(states.every(context.allows)).toBe(true);
    expect(
      states.some(
        (state) =>
          state.filters.filter((filter) => BOUND_OPS.includes(filter.op))
            .length > 1,
      ),
    ).toBe(true);
  }, 30_000);

  test("the store applies its capabilities", () => {
    const store = createQueryStore(TEST_DEF, MEMORY, BASE);
    store.dispatch({ type: "setSort", field: "name", direction: "asc" });
    store.dispatch({
      type: "setFilter",
      filter: { field: "region", op: "in", values: ["north"] },
    });
    store.dispatch({
      type: "setFilter",
      filter: { field: "total", op: "between", min: "5", max: "9" },
    });
    expect(store.getQuery()).toMatchObject({
      filters: [
        { field: "region", op: "in", values: ["north"] },
        { field: "total", op: "between", min: "5", max: "9" },
      ],
      sort: [{ field: "name", direction: "asc" }],
    });
  });
});

describe("the store and browser history", () => {
  test("a filter, search, sort or layout change asks for a new history entry", () => {
    const store = createQueryStore(TEST_DEF, MEMORY, BASE);
    expect(store.getHistoryWrite()).toBe("replace");
    store.dispatch({
      type: "setFilter",
      filter: { field: "status", op: "in", values: ["open"] },
    });
    expect(store.getHistoryWrite()).toBe("push");
    store.dispatch({ type: "setSearch", value: "abc" });
    expect(store.getHistoryWrite()).toBe("push");
    store.setLayout("list");
    expect(store.getHistoryWrite()).toBe("push");
    store.dispatch({ type: "clearSearch" });
    expect(store.getHistoryWrite()).toBe("push");
    store.dispatch({ type: "reset" });
    expect(store.getHistoryWrite()).toBe("push");
  });

  test("a typed search pushes when the previous write was not one and replaces when it was, and a clear always pushes", () => {
    const search: QueryAction = { type: "setSearch", value: "mok" };
    const clear: QueryAction = { type: "clearSearch" };
    const filter: QueryAction = {
      type: "setFilter",
      filter: { field: "status", op: "in", values: ["open"] },
    };
    expect(resolveHistoryWrite(search, "other")).toBe("push");
    expect(resolveHistoryWrite(search, "search")).toBe("replace");
    expect(resolveHistoryWrite(clear, "search")).toBe("push");
    expect(
      resolveHistoryWrite(
        { type: "batch", actions: [search, search] },
        "search",
      ),
    ).toBe("replace");
    expect(
      resolveHistoryWrite(
        { type: "batch", actions: [search, clear] },
        "search",
      ),
    ).toBe("push");
    expect(
      resolveHistoryWrite(
        { type: "batch", actions: [search, filter] },
        "search",
      ),
    ).toBe("push");
    expect(resolveHistoryWrite({ type: "batch", actions: [] }, "search")).toBe(
      "push",
    );
    expect(resolveHistoryWrite(filter, "search")).toBe("push");
  });

  test("a typing run is one history entry, and anything else starts a new run", () => {
    const store = createQueryStore(TEST_DEF, MEMORY, BASE);
    store.dispatch({ type: "setSearch", value: "mok" });
    expect(store.getHistoryWrite()).toBe("push");
    store.dispatch({ type: "setSearch", value: "mokini mandla" });
    expect(store.getHistoryWrite()).toBe("replace");
    store.setLayout("list");
    store.dispatch({ type: "setSearch", value: "lerato" });
    expect(store.getHistoryWrite()).toBe("push");
    store.replace({ ...BASE, search: "abc" });
    store.dispatch({ type: "setSearch", value: "abcd" });
    expect(store.getHistoryWrite()).toBe("push");
    store.endSearchRun();
    store.dispatch({ type: "setSearch", value: "abcde" });
    expect(store.getHistoryWrite()).toBe("push");
    store.dispatch({ type: "clearSearch" });
    expect(store.getHistoryWrite()).toBe("push");
    store.dispatch({ type: "setSearch", value: "xyz" });
    expect(store.getHistoryWrite()).toBe("push");
  });

  test("a change to several parts of the query is one batch: one emit and one history entry", () => {
    const store = createQueryStore(TEST_DEF, MEMORY, {
      ...BASE,
      filters: [{ field: "region", op: "in", values: ["north"] }],
    });
    let emitted = 0;
    store.subscribe(() => {
      emitted += 1;
    });
    store.dispatch({
      type: "batch",
      actions: [
        { type: "removeFilter", field: "region" },
        {
          type: "setFilter",
          filter: { field: "status", op: "in", values: ["open"] },
        },
        { type: "setSort", field: "total", direction: "desc" },
      ],
    });
    expect(emitted).toBe(1);
    expect(store.getHistoryWrite()).toBe("push");
    expect(store.getQuery().filters).toEqual([
      { field: "status", op: "in", values: ["open"] },
    ]);
    expect(store.getQuery().sort).toEqual([
      { field: "total", direction: "desc" },
    ]);
    store.dispatch({
      type: "batch",
      actions: [{ type: "setSearch", value: "abc" }],
    });
    expect(emitted).toBe(2);
    expect(store.getHistoryWrite()).toBe("push");
    store.dispatch({ type: "batch", actions: [] });
    expect(emitted).toBe(2);
  });

  test("replace loads a query and a layout from the URL without a new entry", () => {
    const store = createQueryStore(TEST_DEF, MEMORY, BASE);
    let emitted = 0;
    store.subscribe(() => {
      emitted += 1;
    });
    store.setLayout("board");
    const next: QueryState = {
      ...BASE,
      filters: [{ field: "region", op: "in", values: ["north"] }],
    };
    store.replace(next, "list");
    expect(store.getQuery()).toEqual(next);
    expect(store.getLayout()).toBe("list");
    expect(store.getHistoryWrite()).toBe("replace");
    store.replace(BASE);
    expect(store.getLayout()).toBe("list");
    expect(emitted).toBe(3);
  });

  test("replace keeps what did not change, so nothing refetches for it", () => {
    const store = createQueryStore(TEST_DEF, MEMORY, BASE);
    store.dispatch({
      type: "setFilter",
      filter: { field: "status", op: "in", values: ["open"] },
    });
    const before = store.getQuery();
    const listOpen = (): QueryState["filters"] => [
      { field: "status", op: "in", values: ["open"] },
    ];
    store.replace({ ...before, filters: listOpen() }, "board");
    expect(store.getQuery()).toBe(before);
    expect(store.getLayout()).toBe("board");
    store.replace({
      ...before,
      filters: listOpen(),
      sort: [{ field: "total", direction: "asc" }],
    });
    expect(store.getQuery()).not.toBe(before);
    expect(store.getQuery().filters).toBe(before.filters);
    expect(store.getQuery().sort).toEqual([
      { field: "total", direction: "asc" },
    ]);
  });

  test("a query from outside that nothing answers becomes the default", () => {
    const store = createQueryStore(TEST_DEF, SERVER, BASE);
    store.replace({
      ...BASE,
      filters: [{ field: "region", op: "in", values: ["north"] }],
    });
    expect(store.getQuery()).toEqual(BASE);
    store.replace({
      ...BASE,
      filters: [{ field: "status", op: "in", values: ["nope"] }],
    });
    expect(store.getQuery()).toEqual(BASE);
    const open: QueryState = {
      ...BASE,
      filters: [{ field: "status", op: "in", values: ["open"] }],
    };
    store.replace(open);
    expect(store.getQuery()).toEqual(open);
    expect(
      createQueryStore(TEST_DEF, SERVER, {
        ...BASE,
        sort: [{ field: "missing", direction: "asc" }],
        filters: [{ field: "region", op: "in", values: ["north"] }],
      }).getQuery(),
    ).toEqual(BASE);
  });
});

describe("the URL", () => {
  test("a query round-trips", () => {
    const query: QueryState = {
      ...BASE,
      filters: [
        { field: "status", op: "in", values: ["open"] },
        { field: "total", op: "gte", value: "100" },
      ],
      sort: [{ field: "total", direction: "asc" }],
      cursor: "abc",
    };
    const params = encodeQuery(TEST_DEF, query);
    expect(params.toString()).toBe(
      "f.status.in=open&f.total.gte=100&sort=total.asc&cursor=abc",
    );
    expect(decodeQuery(TEST_DEF, params)).toEqual(query);
  });

  test("several values of one field repeat the parameter", () => {
    const query: QueryState = {
      ...BASE,
      filters: [
        { field: "status", op: "in", values: ["open", "done"] },
        { field: "region", op: "in", values: ["north"] },
      ],
    };
    const params = encodeQuery(TEST_DEF, query);
    expect(params.toString()).toBe(
      "f.status.in=open&f.status.in=done&f.region.in=north",
    );
    expect(decodeQuery(TEST_DEF, params)).toEqual(query);
    expect(
      decodeQuery(
        TEST_DEF,
        new URLSearchParams("f.status.in=open&f.status.in=open"),
      ).filters,
    ).toEqual([{ field: "status", op: "in", values: ["open"] }]);
  });

  test("the keys a grid can put in the URL are the ones its capabilities allow", () => {
    const keys = listQueryKeys(SERVER);
    expect(keys.map((key) => key.name)).toEqual([
      "f.status.in",
      "f.region.in",
      "f.created_at.between",
      "f.total.between",
      "q",
      "sort",
      "cursor",
    ]);
    expect(keys.filter((key) => key.repeated).map((key) => key.name)).toEqual([
      "f.status.in",
      "f.region.in",
      "f.created_at.between",
      "f.total.between",
    ]);
  });

  test("a field named like an object internal is just an unknown field", () => {
    const decoded = decodeQuery(
      TEST_DEF,
      new URLSearchParams("f.__proto__.in=x&f.constructor.in=y"),
    );
    expect(decoded.filters.map((filter) => filter.field)).toEqual([
      "__proto__",
      "constructor",
    ]);
    expect(validateQueryValues(TEST_DEF, decoded)).toEqual({
      code: "unknown_field",
      params: { field: "__proto__" },
    });
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });

  test("the search and the default sort", () => {
    const query = { ...BASE, search: "smi th" };
    const params = encodeQuery(TEST_DEF, query);
    expect(params.toString()).toBe("q=smi+th");
    expect(decodeQuery(TEST_DEF, params)).toEqual(query);
  });
});

describe("values", () => {
  test("a value outside its type is named by code", () => {
    expect(
      validateQueryValues(TEST_DEF, {
        ...BASE,
        filters: [{ field: "status", op: "in", values: ["nope"] }],
      }),
    ).toEqual({ code: "invalid_value", params: { field: "status" } });
    expect(
      validateQueryValues(TEST_DEF, {
        ...BASE,
        filters: [{ field: "missing", op: "in", values: ["x"] }],
      }),
    ).toEqual({ code: "unknown_field", params: { field: "missing" } });
    expect(validateQueryValues(TEST_DEF, { ...BASE, search: "ab" })).toEqual({
      code: "search_length",
      params: { min: 3, max: 80 },
    });
    expect(validateQueryValues(TEST_DEF, BASE)).toBeNull();
  });

  test("a field takes at most its cap of values, twenty by default", () => {
    const ids = Array.from(
      { length: 21 },
      (_, index) =>
        `00000000-0000-0000-0000-${String(index).padStart(12, "0")}`,
    );
    expect(
      validateQueryValues(TEST_DEF, {
        ...BASE,
        filters: [{ field: "id", op: "in", values: ids }],
      }),
    ).toEqual({ code: "too_many_values", params: { field: "id", max: 20 } });
    expect(
      validateQueryValues(TEST_DEF, {
        ...BASE,
        filters: [{ field: "id", op: "in", values: ids.slice(0, 20) }],
      }),
    ).toBeNull();
    const capped = {
      ...TEST_DEF,
      fields: TEST_DEF.fields.map((field) =>
        field.key === "status" ? { ...field, maxValues: 1 } : field,
      ),
    };
    expect(
      validateQueryValues(capped, {
        ...BASE,
        filters: [{ field: "status", op: "in", values: ["open", "done"] }],
      }),
    ).toEqual({ code: "too_many_values", params: { field: "status", max: 1 } });
    expect(
      validateQueryValues(TEST_DEF, {
        ...BASE,
        filters: [{ field: "status", op: "in", values: [] }],
      }),
    ).toEqual({ code: "invalid_value", params: { field: "status" } });
  });
});

describe("chips", () => {
  test("every active filter and the sort get a chip, as data", () => {
    const query: QueryState = {
      ...BASE,
      filters: [
        { field: "status", op: "in", values: ["open", "done"] },
        { field: "total", op: "gte", value: "1000" },
      ],
      sort: [{ field: "total", direction: "asc" }],
    };
    const chips = listFilterChips(TEST_DEF, query, TEST_FORMAT);
    expect(chips).toEqual([
      {
        id: "filter:status:in",
        type: "filter",
        field: "status",
        op: "in",
        operands: [],
        period: null,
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
          {
            value: "done",
            text: "Done",
            clear: {
              type: "removeFilterValue",
              field: "status",
              at: 0,
              value: "done",
            },
          },
        ],
        clear: { type: "removeFilter", field: "status", at: 0 },
      },
      {
        id: "filter:total:gte",
        type: "filter",
        field: "total",
        op: "gte",
        operands: ["10.00"],
        period: null,
        values: [],
        clear: { type: "removeFilter", field: "total", at: 0 },
      },
      {
        id: "sort",
        type: "sort",
        sort: [{ field: "total", direction: "asc" }],
        clear: { type: "resetSort" },
      },
    ]);
    const idle = listFilterChips(TEST_DEF, BASE, TEST_FORMAT);
    expect(idle).toHaveLength(1);
    expect(idle[0].clear).toBeNull();
  });
});
