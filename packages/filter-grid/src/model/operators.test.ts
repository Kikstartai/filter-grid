import { offerAll, TEST_FORMAT } from "./grid-def.fixture.ts";
import { describe, expect, test } from "bun:test";

import { listFilterChips } from "./chips.ts";
import type {
  BaseFieldDef,
  BaseGridDef,
  GridRow,
  SortDirection,
} from "./grid-def.ts";
import type { Filter, QueryState } from "./query-state.ts";
import { createTestSource } from "./grid-def.fixture.ts";
import { listGridCapabilities } from "./capabilities.ts";
import { toLiteralQuery, withLiteralFilters } from "./literal-filters.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";
import {
  BETWEEN_OPS,
  BLANK_OPS,
  FILTER_OPS,
  getFilterValueType,
  isFieldOp,
  isFilterOp,
  isLiteralOp,
  LIST_OPS,
  listFieldOps,
  listFixedValues,
  OPERATORS,
  PERIOD_OPS,
  resolveFilterType,
  VALUE_OPS,
  type FilterOp,
} from "./operators.ts";
import {
  applyAction,
  defaultQuery,
  listAvailability,
} from "./query-actions.ts";
import { decodeQuery, encodeQuery, listQueryKeys } from "./query-url.ts";
import { validateFilterOps, validateQueryValues } from "./query-validate.ts";
import { applyScope, withScope, type QueryScope } from "./scope.ts";
import { validateUserQuery } from "./query-store.ts";

const DEF: BaseGridDef = offerAll({
  id: "files",
  defaultSort: [{ field: "created_at", direction: "desc" }],
  fields: [
    { key: "id", label: "ID", type: "id" },
    { key: "name", label: "Name", type: "text" },
    { key: "note", label: "Note", type: "text", nullable: true },
    { key: "size", label: "Size", type: "integer" },
    { key: "rate", label: "Rate", type: "decimal", nullable: true },
    { key: "starred", label: "Starred", type: "boolean" },
    { key: "due", label: "Due", type: "date", nullable: true },
    { key: "created_at", label: "Created", type: "datetime" },
    { key: "deleted_at", label: "Deleted", type: "datetime", nullable: true },
    { key: "folder_id", label: "Folder", type: "id", nullable: true },
    { key: "tags", label: "Tags", type: "array", nullable: true },
    { key: "labels", label: "Labels", type: "array", nullable: true },
  ],
});

const BASE = defaultQuery(DEF);
const FOLDER = "11111111-1111-4111-8111-111111111111";
const CAPABILITIES = listGridCapabilities(DEF);

function getDefField(key: string): BaseFieldDef {
  const field = DEF.fields.find((item) => item.key === key);
  if (!field) {
    throw new Error(key);
  }
  return field;
}

function one(field: string, op: FilterOp, value: string): Filter {
  return { field, op, value } as Filter;
}

function pair(field: string, op: FilterOp, min: string, max: string): Filter {
  return { field, op, min, max } as Filter;
}

function list(field: string, op: FilterOp, values: (string | null)[]): Filter {
  return { field, op, values } as Filter;
}

function none(field: string, op: FilterOp): Filter {
  return { field, op } as Filter;
}

function withFilters(
  filters: Filter[],
  sort = "created_at",
  direction: SortDirection = "desc",
): QueryState {
  return { ...BASE, filters, sort: [{ field: sort, direction }] };
}

describe("the operator table", () => {
  test("holds the 18 operators in their agreed order", () => {
    expect(FILTER_OPS).toEqual([
      "eq",
      "neq",
      "contains",
      "not_contains",
      "starts_with",
      "ends_with",
      "gt",
      "gte",
      "lt",
      "lte",
      "between",
      "not_between",
      "in_period",
      "in",
      "none_of",
      "all_of",
      "blank",
      "not_blank",
    ]);
    expect(isFilterOp("between")).toBe(true);
    expect(isFilterOp("like")).toBe(false);
    expect(isFilterOp("toString")).toBe(false);
  });

  test("offers every operator to some filter type", () => {
    const offered = new Set(Object.values(OPERATORS).flat());
    expect(FILTER_OPS.filter((op) => !offered.has(op))).toEqual([]);
  });

  test("lists each filter type's ops in the global order", () => {
    for (const ops of Object.values(OPERATORS)) {
      const ordered: readonly FilterOp[] = ops;
      expect(ordered).toEqual(FILTER_OPS.filter((op) => ordered.includes(op)));
    }
  });

  test("gives each op list one value type", () => {
    const lists = [
      [VALUE_OPS, "value"],
      [BETWEEN_OPS, "between"],
      [PERIOD_OPS, "period"],
      [LIST_OPS, "list"],
      [BLANK_OPS, "blank"],
    ] as const;
    for (const [ops, valueType] of lists) {
      for (const op of ops) {
        expect(getFilterValueType(op)).toBe(valueType);
      }
    }
  });

  test("gives each operator the shape of its value", () => {
    expect(getFilterValueType("eq")).toBe("value");
    expect(getFilterValueType("contains")).toBe("value");
    expect(getFilterValueType("lte")).toBe("value");
    expect(getFilterValueType("between")).toBe("between");
    expect(getFilterValueType("not_between")).toBe("between");
    expect(getFilterValueType("in")).toBe("list");
    expect(getFilterValueType("all_of")).toBe("list");
    expect(getFilterValueType("in_period")).toBe("period");
    expect(getFilterValueType("blank")).toBe("blank");
    expect(getFilterValueType("not_blank")).toBe("blank");
  });

  test("reads a field's filter type from its type, options and lookup", () => {
    const filterType = (field: Partial<BaseFieldDef>) =>
      resolveFilterType({ key: "x", label: "X", type: "text", ...field });
    expect(filterType({})).toBe("text");
    expect(filterType({ options: [{ value: "a", label: "A" }] })).toBe(
      "choice",
    );
    expect(filterType({ lookup: { labelField: "x_name" } })).toBe("choice");
    expect(filterType({ type: "enum" })).toBe("choice");
    expect(filterType({ type: "boolean" })).toBe("choice");
    expect(filterType({ type: "id" })).toBe("choice");
    expect(filterType({ type: "integer" })).toBe("number");
    expect(filterType({ type: "decimal" })).toBe("number");
    expect(filterType({ type: "money" })).toBe("number");
    expect(filterType({ type: "date" })).toBe("date");
    expect(filterType({ type: "datetime" })).toBe("date");
    expect(filterType({ type: "array" })).toBe("array");
    expect(
      filterType({ type: "array", options: [{ value: "a", label: "A" }] }),
    ).toBe("array");
  });
});

describe("the operators a field can take", () => {
  const ops = (key: string) => listFieldOps(getDefField(key));
  const compared: FilterOp[] = [
    "eq",
    "neq",
    "gt",
    "gte",
    "lt",
    "lte",
    "between",
    "not_between",
  ];

  test("a text field matches text, and blank only when nullable", () => {
    const text: FilterOp[] = [
      "eq",
      "neq",
      "contains",
      "not_contains",
      "starts_with",
      "ends_with",
    ];
    expect(ops("name")).toEqual(text);
    expect(ops("note")).toEqual([...text, "blank", "not_blank"]);
  });

  test("a number compares, and a date adds a period", () => {
    expect(ops("size")).toEqual(compared);
    expect(ops("rate")).toEqual([...compared, "blank", "not_blank"]);
    expect(ops("created_at")).toEqual([...compared, "in_period"]);
    expect(ops("due")).toEqual([
      ...compared,
      "in_period",
      "blank",
      "not_blank",
    ]);
  });

  test("a choice is any or none of its values", () => {
    expect(ops("starred")).toEqual(["in", "none_of"]);
    expect(ops("folder_id")).toEqual(["in", "none_of", "blank", "not_blank"]);
  });

  test("an array holds any, all or none, and is blank but never not blank", () => {
    expect(ops("tags")).toEqual(["in", "none_of", "all_of", "blank"]);
    expect(listFieldOps({ key: "x", label: "X", type: "array" })).toEqual([
      "in",
      "none_of",
      "all_of",
    ]);
  });

  test("isFieldOp agrees with the list", () => {
    expect(isFieldOp(getDefField("size"), "between")).toBe(true);
    expect(isFieldOp(getDefField("size"), "contains")).toBe(false);
    expect(isFieldOp(getDefField("name"), "blank")).toBe(false);
    expect(isFieldOp(getDefField("tags"), "not_blank")).toBe(false);
  });

  test("a period, and none of a field's fixed values, are the browser's to resolve", () => {
    expect(listFixedValues(getDefField("starred"))).toEqual(["true", "false"]);
    expect(listFixedValues(getDefField("folder_id"))).toBeNull();
    expect(isLiteralOp(getDefField("due"), "in_period")).toBe(true);
    expect(isLiteralOp(getDefField("starred"), "none_of")).toBe(true);
    expect(isLiteralOp(getDefField("starred"), "in")).toBe(false);
    expect(isLiteralOp(getDefField("folder_id"), "none_of")).toBe(false);
    const options = [{ value: "a", label: "A" }];
    expect(
      isLiteralOp({ key: "x", label: "X", type: "array", options }, "none_of"),
    ).toBe(false);
  });
});

describe("the URL of every operator", () => {
  const filters: Filter[] = [
    one("name", "eq", "Invoice"),
    one("note", "neq", "n/a"),
    one("note", "contains", "a..b"),
    one("name", "not_contains", "draft"),
    one("name", "starts_with", "inv"),
    one("note", "ends_with", ".pdf"),
    one("size", "gt", "5"),
    one("size", "gte", "6"),
    one("size", "lt", "20"),
    one("size", "lte", "19"),
    pair("rate", "between", "1.5", "2.5"),
    pair("size", "not_between", "10", "12"),
    { field: "due", op: "in_period", preset: "last-7-days" },
    list("folder_id", "in", [FOLDER, null]),
    list("starred", "none_of", ["true"]),
    list("tags", "all_of", ["red", "blue"]),
    none("note", "blank"),
    none("rate", "not_blank"),
  ];
  const query: QueryState = { ...BASE, filters };

  test("each filter is one key per field and operator, and reads back as itself", () => {
    const params = encodeQuery(DEF, query);
    expect(params.get("f.name.eq")).toBe("Invoice");
    expect(params.get("f.note.neq")).toBe("n/a");
    expect(params.get("f.note.contains")).toBe("a..b");
    expect(params.get("f.name.not_contains")).toBe("draft");
    expect(params.get("f.name.starts_with")).toBe("inv");
    expect(params.get("f.note.ends_with")).toBe(".pdf");
    expect(params.get("f.size.gt")).toBe("5");
    expect(params.get("f.size.gte")).toBe("6");
    expect(params.get("f.size.lt")).toBe("20");
    expect(params.get("f.size.lte")).toBe("19");
    expect(params.get("f.rate.between")).toBe("1.5..2.5");
    expect(params.get("f.size.not_between")).toBe("10..12");
    expect(params.get("f.due.in_period")).toBe("last-7-days");
    expect(params.getAll("f.folder_id.in")).toEqual([FOLDER, "_empty"]);
    expect(params.get("f.starred.none_of")).toBe("true");
    expect(params.getAll("f.tags.all_of")).toEqual(["red", "blue"]);
    expect(params.get("f.note.blank")).toBe("");
    expect(params.get("f.rate.not_blank")).toBe("");
    expect(decodeQuery(DEF, params)).toEqual(query);
  });

  test("a field takes several filters, of one operator or of many", () => {
    const several: QueryState = {
      ...BASE,
      filters: [
        one("size", "gt", "5"),
        one("size", "gt", "9"),
        one("name", "contains", "a"),
        one("name", "not_contains", "b"),
      ],
    };
    const params = encodeQuery(DEF, several);
    expect(params.getAll("f.size.gt")).toEqual(["5", "9"]);
    expect(decodeQuery(DEF, params)).toEqual(several);
  });

  test("a repeat is read once, a pair may leave one end open, and a value the operator cannot hold is dropped", () => {
    const decoded = decodeQuery(
      DEF,
      new URLSearchParams(
        [
          "f.name.contains=a",
          "f.name.contains=a",
          "f.tags.in=x",
          "f.tags.in=x",
          "f.note.blank=",
          "f.note.blank=1",
          "f.size.between=5..",
          "f.size.between=..9",
          "f.size.between=..",
          "f.size.gt=",
          "f.due.in_period=someday",
        ].join("&"),
      ),
    );
    expect(decoded.filters).toEqual([
      one("name", "contains", "a"),
      list("tags", "in", ["x"]),
      none("note", "blank"),
      { field: "size", op: "between", min: "5", max: null },
      { field: "size", op: "between", min: null, max: "9" },
    ]);
  });

  test("the old keys, the old operator names and unknown operators are ignored", () => {
    const decoded = decodeQuery(
      DEF,
      new URLSearchParams(
        [
          "f.starred=true",
          "f.folder_id=_not_empty",
          "f.starred=!true",
          "r.size=5..9",
          "c.name=inv",
          "nc.name=x",
          "sw.name=x",
          "ew.name=x",
          "ne.name=x",
          "o.tags=red",
          "f.size.like=5",
          "f..eq=5",
          "f.size.greater_than=5",
          "f.size.less_or_equal=9",
          "f.name.equals=x",
          "f.name.not_equals=x",
          "f.tags.any_of=red",
        ].join("&"),
      ),
    );
    expect(decoded).toEqual(BASE);
  });

  test("every key a query writes is one the capabilities list", () => {
    const capabilities = withLiteralFilters(
      DEF,
      createTestSource(listGridCapabilities(DEF, true)),
    ).capabilities;
    const names = listQueryKeys(capabilities).map((key) => key.name);
    for (const name of encodeQuery(DEF, query).keys()) {
      expect(names).toContain(name);
    }
    expect(names).toContain("f.labels.in");
    expect(names).toContain("f.id.in");
    expect(names).not.toContain("f.tags.eq");
  });
});

describe("the values of each operator", () => {
  const valid = (...filters: Filter[]) =>
    validateQueryValues(DEF, { ...BASE, filters });

  test("a boolean is true or false", () => {
    expect(valid(list("starred", "in", ["true"]))).toBeNull();
    expect(valid(list("starred", "in", ["yes"]))?.code).toBe("invalid_value");
  });

  test("a date is a calendar day and a decimal takes a fraction", () => {
    const due = (value: string) => valid(one("due", "gte", value));
    expect(due("2026-02-28")).toBeNull();
    expect(due("2026-02-28T00:00:00Z")?.code).toBe("invalid_value");
    expect(due("2026-13-01")?.code).toBe("invalid_value");
    expect(due("2026-02-31")?.code).toBe("invalid_value");
    expect(due("2028-02-29")).toBeNull();
    const rate = (value: string) => valid(one("rate", "lt", value));
    expect(rate("-12.375")).toBeNull();
    expect(rate("1e3")?.code).toBe("invalid_value");
    expect(valid(one("size", "eq", "1.5"))?.code).toBe("invalid_value");
  });

  test("a datetime takes a day or an instant", () => {
    expect(valid(one("created_at", "eq", "2026-03-03"))).toBeNull();
    expect(valid(one("created_at", "lt", "2026-03-03T10:00:00Z"))).toBeNull();
    expect(valid(one("created_at", "lt", "soon"))?.code).toBe("invalid_value");
  });

  test("both sides of a pair are checked", () => {
    expect(valid(pair("size", "between", "1", "9"))).toBeNull();
    expect(valid(pair("size", "not_between", "1", "x"))?.code).toBe(
      "invalid_value",
    );
  });

  test("a list is never empty, stays under the cap, and holds a blank only when the field may be blank", () => {
    expect(valid(list("tags", "in", ["red"]))).toBeNull();
    expect(valid(list("tags", "in", []))?.code).toBe("invalid_value");
    expect(
      valid(
        list(
          "tags",
          "in",
          Array.from({ length: 21 }, (_, at) => `t${at}`),
        ),
      )?.code,
    ).toBe("too_many_values");
    expect(valid(list("folder_id", "in", [FOLDER, null]))).toBeNull();
    expect(valid(list("starred", "in", [null]))?.code).toBe("invalid_value");
    expect(valid(list("folder_id", "none_of", ["not-a-uuid"]))?.code).toBe(
      "invalid_value",
    );
  });

  test("a text value is trimmed, non-empty and capped", () => {
    expect(valid(one("name", "starts_with", "a"))).toBeNull();
    expect(valid(one("name", "contains", "   "))?.code).toBe("invalid_value");
    expect(valid(one("name", "contains", "a".repeat(81)))?.code).toBe(
      "invalid_value",
    );
  });

  test("an operator the field's filter type does not take is refused by name", () => {
    expect(valid(one("size", "contains", "1"))).toEqual({
      code: "invalid_op",
      params: { field: "size", op: "contains" },
    });
    expect(valid(list("name", "in", ["red"]))?.code).toBe("invalid_op");
    expect(valid(list("starred", "all_of", ["true"]))?.code).toBe("invalid_op");
    expect(valid(none("name", "blank"))?.code).toBe("invalid_op");
    expect(valid(none("tags", "not_blank"))?.code).toBe("invalid_op");
    expect(valid(one("name", "like" as FilterOp, "a"))).toEqual({
      code: "invalid_op",
      params: { field: "name", op: "like" },
    });
    expect(valid(one("nope", "eq", "a"))).toEqual({
      code: "unknown_field",
      params: { field: "nope" },
    });
  });

  test("one cap applies to the user's filters, and a source's read counts none", () => {
    const filters = (count: number) =>
      Array.from({ length: count }, () => one("name", "contains", "a"));
    const capabilities = listGridCapabilities(DEF);
    const user = (count: number) =>
      validateUserQuery(DEF, capabilities, {
        ...BASE,
        filters: filters(count),
      });
    expect(user(20)).toBeNull();
    expect(user(21)).toEqual({
      code: "too_many_filters",
      params: { max: 20 },
    });
    expect(valid(...filters(21))).toBeNull();
    expect(
      validateFilterOps(DEF, { ...BASE, filters: filters(21) }),
    ).toBeNull();
  });

  test("the server refuses a period and none of fixed values by name", () => {
    const check = (...filters: Filter[]) =>
      validateFilterOps(DEF, { ...BASE, filters });
    expect(check({ field: "due", op: "in_period", preset: "today" })).toEqual({
      code: "literal_required",
      params: { field: "due", op: "in_period" },
    });
    expect(check(list("starred", "none_of", ["true"]))).toEqual({
      code: "literal_required",
      params: { field: "starred", op: "none_of" },
    });
    expect(check(list("folder_id", "none_of", [FOLDER]))).toBeNull();
    expect(check(list("tags", "none_of", ["red"]))).toBeNull();
    expect(check(one("size", "contains", "1"))).toEqual({
      code: "invalid_op",
      params: { field: "size", op: "contains" },
    });
    expect(check(one("nope", "eq", "a"))).toBeNull();
  });
});

const ROWS: GridRow[] = [
  {
    id: "a",
    name: "Invoice March",
    note: "paid.pdf",
    size: 5,
    rate: 1.5,
    starred: true,
    due: "2026-03-01",
    created_at: "2026-03-01T10:00:00.000000Z",
    deleted_at: null,
    folder_id: FOLDER,
    tags: ["red", "blue"],
    labels: null,
  },
  {
    id: "b",
    name: "invoice April",
    note: null,
    size: 10,
    rate: 2.25,
    starred: false,
    due: "2026-04-15",
    created_at: "2026-04-15T10:00:00.000000Z",
    deleted_at: null,
    folder_id: FOLDER,
    tags: ["green"],
    labels: ["x"],
  },
  {
    id: "c",
    name: "Receipt",
    note: "draft",
    size: 20,
    rate: null,
    starred: false,
    due: null,
    created_at: "2026-05-01T10:00:00.000000Z",
    deleted_at: "2026-05-02T10:00:00.000000Z",
    folder_id: null,
    tags: null,
    labels: [],
  },
];

describe("the memory source runs every operator", () => {
  const source = createMemoryDataSource(DEF, ROWS);
  const signal = new AbortController().signal;
  const ids = async (...filters: Filter[]) => {
    const page = await source.fetchPage(
      withFilters(filters, "size", "asc"),
      50,
      signal,
    );
    return page.rows.map((row) => row.id);
  };
  const idsOr = async (...filters: Filter[]) => {
    const page = await source.fetchPage(
      { ...withFilters(filters, "size", "asc"), combine: "or" },
      50,
      signal,
    );
    return page.rows.map((row) => row.id);
  };

  test("the number operators, open bounds leaving the bound itself out", async () => {
    expect(await ids(one("size", "eq", "10"))).toEqual(["b"]);
    expect(await ids(one("size", "neq", "10"))).toEqual(["a", "c"]);
    expect(await ids(one("size", "gt", "5"))).toEqual(["b", "c"]);
    expect(await ids(one("size", "gte", "5"))).toEqual(["a", "b", "c"]);
    expect(await ids(one("size", "lt", "20"))).toEqual(["a", "b"]);
    expect(await ids(one("size", "lte", "10"))).toEqual(["a", "b"]);
    expect(await ids(pair("size", "between", "5", "10"))).toEqual(["a", "b"]);
    expect(await ids(pair("size", "not_between", "6", "20"))).toEqual(["a"]);
  });

  test("an exclusion is everything outside it, a blank cell included", async () => {
    expect(await ids(pair("rate", "not_between", "1", "2"))).toEqual([
      "b",
      "c",
    ]);
    expect(await ids(pair("rate", "between", "1", "2"))).toEqual(["a"]);
    expect(await ids(one("rate", "neq", "1.5"))).toEqual(["b", "c"]);
  });

  test("blank and not blank on a number, a text and a lookup", async () => {
    expect(await ids(none("rate", "blank"))).toEqual(["c"]);
    expect(await ids(none("rate", "not_blank"))).toEqual(["a", "b"]);
    expect(await ids(none("note", "blank"))).toEqual(["b"]);
    expect(await ids(none("note", "not_blank"))).toEqual(["a", "c"]);
    expect(await ids(none("folder_id", "blank"))).toEqual(["c"]);
    expect(await ids(none("folder_id", "not_blank"))).toEqual(["a", "b"]);
  });

  test("two filters on one field both apply", async () => {
    expect(
      await ids(one("size", "gte", "5"), one("size", "neq", "10")),
    ).toEqual(["a", "c"]);
    expect(
      await ids(
        one("name", "contains", "invoice"),
        one("name", "not_contains", "april"),
      ),
    ).toEqual(["a"]);
  });

  test("a date field compares calendar days", async () => {
    expect(await ids(one("due", "eq", "2026-03-01"))).toEqual(["a"]);
    expect(await ids(one("due", "neq", "2026-03-01"))).toEqual(["b", "c"]);
    expect(await ids(one("due", "gt", "2026-03-01"))).toEqual(["b"]);
    expect(await ids(one("due", "lt", "2026-04-15"))).toEqual(["a"]);
  });

  test("a day on a datetime is the whole day", async () => {
    expect(await ids(one("created_at", "eq", "2026-03-01"))).toEqual(["a"]);
    expect(await ids(one("created_at", "neq", "2026-03-01"))).toEqual([
      "b",
      "c",
    ]);
    expect(await ids(one("created_at", "gt", "2026-03-01"))).toEqual([
      "b",
      "c",
    ]);
    expect(await ids(one("created_at", "lte", "2026-04-15"))).toEqual([
      "a",
      "b",
    ]);
    expect(
      await ids(pair("created_at", "between", "2026-03-01", "2026-04-15")),
    ).toEqual(["a", "b"]);
  });

  test("the text operators ignore case, and a negation keeps a blank cell", async () => {
    expect(await ids(one("name", "starts_with", "INV"))).toEqual(["a", "b"]);
    expect(await ids(one("name", "ends_with", "april"))).toEqual(["b"]);
    expect(await ids(one("note", "contains", "PDF"))).toEqual(["a"]);
    expect(await ids(one("note", "not_contains", "pdf"))).toEqual(["b", "c"]);
    expect(await ids(one("note", "neq", "draft"))).toEqual(["a", "b"]);
    expect(await ids(one("name", "neq", "receipt"))).toEqual(["a", "b", "c"]);
    expect(await ids(one("name", "eq", "Receipt"))).toEqual(["c"]);
  });

  test("a choice is any or none of its values, a blank one included when asked", async () => {
    expect(await ids(list("starred", "in", ["true"]))).toEqual(["a"]);
    expect(await ids(list("starred", "in", ["false"]))).toEqual(["b", "c"]);
    expect(await ids(list("starred", "none_of", ["true"]))).toEqual(["b", "c"]);
    expect(await ids(list("folder_id", "in", [null]))).toEqual(["c"]);
    expect(await ids(list("folder_id", "in", [FOLDER, null]))).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(await ids(list("folder_id", "none_of", [FOLDER]))).toEqual(["c"]);
  });

  test("an array holds any, all or none of the values, and an empty list is blank", async () => {
    expect(await ids(list("tags", "in", ["blue", "green"]))).toEqual([
      "a",
      "b",
    ]);
    expect(await ids(list("labels", "in", ["x"]))).toEqual(["b"]);
    expect(await ids(list("tags", "all_of", ["red", "blue"]))).toEqual(["a"]);
    expect(await ids(list("tags", "all_of", ["red", "green"]))).toEqual([]);
    expect(await ids(list("tags", "none_of", ["red"]))).toEqual(["b", "c"]);
    expect(await ids(none("tags", "blank"))).toEqual(["c"]);
    expect(await ids(none("labels", "blank"))).toEqual(["a", "c"]);
  });

  test("match any ORs every filter", async () => {
    expect(
      await idsOr(
        one("name", "starts_with", "rec"),
        list("tags", "in", ["red"]),
      ),
    ).toEqual(["a", "c"]);
  });

  test("a client grid allows every operator", () => {
    const capabilities = listGridCapabilities(DEF, true);
    for (const field of DEF.fields) {
      expect(capabilities.filterOps[field.key]).toEqual(
        listFieldOps(field).filter((op) => !isLiteralOp(field, op)),
      );
    }
    const literal = source.capabilities.filterOps;
    expect(literal.due).toEqual(listFieldOps(getDefField("due")));
    expect(literal.starred).toEqual(["in", "none_of"]);
    const availability = listAvailability(DEF, BASE, source.capabilities);
    for (const field of DEF.fields) {
      expect(availability.filters[field.key].map((entry) => entry.op)).toEqual(
        listFieldOps(field),
      );
      expect(
        availability.filters[field.key].every((entry) => entry.available),
      ).toBe(true);
    }
  });
});

describe("the actions of a filter", () => {
  const memory = listGridCapabilities(DEF, true);
  const run = (query: QueryState, action: Parameters<typeof applyAction>[2]) =>
    applyAction(DEF, query, action, memory);

  test("setFilter replaces the field's filter at a position, else adds one at the end", () => {
    const first = run(BASE, {
      type: "setFilter",
      filter: one("name", "contains", "a"),
    });
    const second = run(first, {
      type: "setFilter",
      filter: one("name", "not_contains", "b"),
      at: 1,
    });
    expect(second.filters).toEqual([
      one("name", "contains", "a"),
      one("name", "not_contains", "b"),
    ]);
    const replaced = run(second, {
      type: "setFilter",
      filter: one("name", "ends_with", "c"),
      at: 0,
    });
    expect(replaced.filters).toEqual([
      one("name", "ends_with", "c"),
      one("name", "not_contains", "b"),
    ]);
    const defaulted = run(replaced, {
      type: "setFilter",
      filter: one("name", "eq", "d"),
    });
    expect(defaulted.filters[0]).toEqual(one("name", "eq", "d"));
  });

  test("a position keeps the other fields' filters where they are", () => {
    const query: QueryState = {
      ...BASE,
      filters: [
        one("size", "gte", "1"),
        one("rate", "gte", "1"),
        one("size", "neq", "5"),
      ],
    };
    const replaced = run(query, {
      type: "setFilter",
      filter: one("size", "lte", "3"),
      at: 1,
    });
    expect(replaced.filters).toEqual([
      query.filters[0],
      query.filters[1],
      one("size", "lte", "3"),
    ]);
  });

  test("removeFilter takes one filter by position, or every filter on the field", () => {
    const query: QueryState = {
      ...BASE,
      filters: [
        one("size", "gte", "1"),
        one("name", "contains", "a"),
        one("size", "neq", "5"),
      ],
    };
    expect(
      run(query, { type: "removeFilter", field: "size", at: 0 }).filters,
    ).toEqual([one("name", "contains", "a"), one("size", "neq", "5")]);
    expect(run(query, { type: "removeFilter", field: "size" }).filters).toEqual(
      [one("name", "contains", "a")],
    );
  });

  test("a list is set without repeats, trimmed by value and gone with its last value", () => {
    const set = run(BASE, {
      type: "setFilter",
      filter: list("tags", "in", ["a", "b", "a"]),
    });
    expect(set.filters).toEqual([list("tags", "in", ["a", "b"])]);
    const less = run(set, {
      type: "removeFilterValue",
      field: "tags",
      at: 0,
      value: "a",
    });
    expect(less.filters).toEqual([list("tags", "in", ["b"])]);
    expect(
      run(less, { type: "removeFilterValue", field: "tags", at: 0, value: "b" })
        .filters,
    ).toEqual([]);
    expect(
      run(BASE, { type: "setFilter", filter: list("tags", "in", []) }).filters,
    ).toEqual([]);
  });

  test("none of every fixed value is refused, since nothing would be left", () => {
    const capabilities = withLiteralFilters(
      DEF,
      createMemoryDataSource(DEF, ROWS),
    ).capabilities;
    const context = capabilities;
    const kept = applyAction(
      DEF,
      BASE,
      { type: "setFilter", filter: list("starred", "none_of", ["true"]) },
      context,
    );
    expect(kept.filters).toEqual([list("starred", "none_of", ["true"])]);
    const all = applyAction(
      DEF,
      BASE,
      {
        type: "setFilter",
        filter: list("starred", "none_of", ["true", "false"]),
      },
      context,
    );
    expect(all).toBe(BASE);
  });

  test("each filter has a chip that clears just itself", () => {
    const query: QueryState = {
      ...BASE,
      filters: [
        one("size", "gt", "1"),
        one("size", "neq", "5"),
        one("name", "starts_with", "inv"),
        list("tags", "in", ["red", null]),
        none("note", "blank"),
      ],
    };
    const chips = listFilterChips(DEF, query, TEST_FORMAT);
    expect(chips.map((chip) => chip.id)).toEqual([
      "filter:size:gt",
      "filter:size:neq:1",
      "filter:name:starts_with",
      "filter:tags:in",
      "filter:note:blank",
      "sort",
    ]);
    expect(chips[0]).toMatchObject({ op: "gt", operands: ["1"] });
    expect(chips[1]).toMatchObject({
      op: "neq",
      operands: ["5"],
      clear: { type: "removeFilter", field: "size", at: 1 },
    });
    expect(chips[2]).toMatchObject({
      op: "starts_with",
      operands: ["inv"],
      clear: { type: "removeFilter", field: "name", at: 0 },
    });
    expect(chips[3]).toMatchObject({
      op: "in",
      operands: [],
      values: [
        {
          value: "red",
          text: "red",
          clear: {
            type: "removeFilterValue",
            field: "tags",
            at: 0,
            value: "red",
          },
        },
        {
          value: null,
          text: null,
          clear: {
            type: "removeFilterValue",
            field: "tags",
            at: 0,
            value: null,
          },
        },
      ],
    });
    expect(chips[4]).toMatchObject({ op: "blank", operands: [], values: [] });
  });
});

describe("a date period", () => {
  test("resolves to the viewer's calendar days on a date field", () => {
    const now = new Date(2026, 2, 15, 9, 30);
    const literal = toLiteralQuery(
      DEF,
      {
        ...BASE,
        filters: [{ field: "due", op: "in_period", preset: "this-month" }],
      },
      now,
    );
    expect(literal.filters).toEqual([
      pair("due", "between", "2026-03-01", "2026-03-31"),
    ]);
    expect(validateQueryValues(DEF, literal)).toBeNull();
    expect(validateFilterOps(DEF, literal)).toBeNull();
  });
});

describe("a scope", () => {
  const scope: QueryScope = {
    filters: [list("folder_id", "in", [FOLDER]), none("deleted_at", "blank")],
  };

  test("is ANDed into every request and never into the user's query", async () => {
    const seen: QueryState[] = [];
    const record = async (query: QueryState) => {
      seen.push(query);
    };
    const source = withScope(
      createTestSource(CAPABILITIES, {
        fetchPage: async (query) => {
          await record(query);
          return { rows: [], nextCursor: null };
        },
        fetchCount: async (query) => {
          await record(query);
          return { count: 0, capped: false };
        },
        fetchTotals: async (query) => {
          await record(query);
          return [];
        },
        fetchGroups: async (query) => {
          await record(query);
          return { groups: [], truncated: false };
        },
      }),
      scope,
    );
    const signal = new AbortController().signal;
    const own = list("starred", "in", ["true"]);
    const user: QueryState = { ...BASE, filters: [own] };
    await source.fetchPage(user, 10, signal);
    await source.fetchCount(user, false, signal);
    await source.fetchTotals(user, signal);
    await source.fetchGroups(user, signal);
    expect(seen).toHaveLength(4);
    for (const query of seen) {
      expect(query.filters).toEqual([...(scope.filters ?? []), own]);
    }
    expect(user.filters).toEqual([own]);
    expect(
      listFilterChips(DEF, user, TEST_FORMAT).map((chip) => chip.id),
    ).toEqual(["filter:starred:in", "sort"]);
  });

  test("takes its fields and Match any out of what is available", () => {
    const { capabilities } = withScope(
      createTestSource(listGridCapabilities(DEF, true)),
      scope,
    );
    expect(Object.keys(capabilities.filterOps)).not.toContain("folder_id");
    expect(Object.keys(capabilities.filterOps)).not.toContain("deleted_at");
    expect(capabilities.filterOps.starred).toEqual(["in"]);
    expect(capabilities.groupFields).toEqual(["name", "note", "starred"]);
    expect(capabilities.combineOr).toBe(false);
    expect(capabilities.allows(BASE)).toBe(true);
    expect(
      capabilities.allows(withFilters([list("folder_id", "in", [FOLDER])])),
    ).toBe(false);
    expect(capabilities.allows({ ...BASE, combine: "or" })).toBe(false);
    const names = listQueryKeys(capabilities).map((key) => key.name);
    expect(names).not.toContain("f.folder_id.in");
    expect(names).toContain("f.starred.in");
  });

  test("filters a client grid's rows by any operator", async () => {
    const source = withScope(createMemoryDataSource(DEF, ROWS), {
      filters: [
        none("deleted_at", "blank"),
        one("size", "gt", "5"),
        one("name", "starts_with", "inv"),
      ],
    });
    const signal = new AbortController().signal;
    const page = await source.fetchPage(BASE, 10, signal);
    expect(page.rows.map((row) => row.id)).toEqual(["b"]);
    expect((await source.fetchCount(BASE, false, signal)).count).toBe(1);
  });

  test("an empty scope is no wrapper at all", () => {
    const source = createTestSource(CAPABILITIES);
    expect(withScope(source, {})).toBe(source);
    expect(withScope(source, { filters: [] })).toBe(source);
    const filter = list("a", "in", ["b"]);
    expect(applyScope(BASE, { filters: [filter] }).filters).toEqual([filter]);
  });
});
