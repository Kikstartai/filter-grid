import type { DataSource, GroupHeader } from "./data-source.ts";
import type { BaseGridDef, GridRow } from "./grid-def.ts";
import type { Filter, QueryState } from "./query-state.ts";

export const CONFORMANCE_TIME_ZONE = "Africa/Johannesburg";

const CONFORMANCE_PAGE_SIZE = 3;

const STATUSES = ["open", "paid", "shipped"];
const TAGS = ["red", "blue"];
const LABELS = ["x", "y", "z"];

function toOptions(values: string[]): { value: string; label: string }[] {
  return values.map((value) => ({ value, label: value }));
}

export const CONFORMANCE_DEF: BaseGridDef = {
  id: "conformance",
  fields: [
    { key: "id", label: "Id", type: "integer", sortable: true },
    { key: "name", label: "Name", type: "text", sortable: true },
    { key: "note", label: "Note", type: "text", nullable: true },
    {
      key: "status",
      label: "Status",
      type: "enum",
      options: toOptions(STATUSES),
      grouping: true,
      sortable: true,
    },
    {
      key: "tag",
      label: "Tag",
      type: "enum",
      nullable: true,
      options: toOptions(TAGS),
      grouping: true,
    },
    { key: "qty", label: "Qty", type: "integer", nullable: true },
    { key: "amount", label: "Amount", type: "money", sortable: true },
    { key: "day", label: "Day", type: "date", nullable: true },
    { key: "at", label: "At", type: "datetime", sortable: true },
    {
      key: "labels",
      label: "Labels",
      type: "array",
      nullable: true,
      options: toOptions(LABELS),
    },
  ],
  filters: [
    "name",
    "note",
    "status",
    "tag",
    "qty",
    "amount",
    "day",
    "at",
    "labels",
  ],
  defaultSort: [{ field: "id", direction: "asc" }],
  totalFields: ["amount"],
  searchFields: ["name", "note", "qty"],
};

export const CONFORMANCE_ROWS: GridRow[] = [
  {
    id: 1,
    name: "alpha",
    note: "gift wrap",
    status: "open",
    tag: "red",
    qty: 5,
    amount: 100,
    day: "2026-03-01",
    at: "2026-03-02T21:30:00Z",
    labels: ["x"],
  },
  {
    id: 2,
    name: "bravo",
    note: null,
    status: "paid",
    tag: "blue",
    qty: 10,
    amount: 200,
    day: "2026-03-02",
    at: "2026-03-02T22:30:00Z",
    labels: ["x", "y"],
  },
  {
    id: 3,
    name: "charlie",
    note: "no gift",
    status: "paid",
    tag: null,
    qty: null,
    amount: 150,
    day: null,
    at: "2026-03-03T12:00:00Z",
    labels: null,
  },
  {
    id: 4,
    name: "delta",
    note: "rush",
    status: "shipped",
    tag: "red",
    qty: 0,
    amount: 300,
    day: "2026-03-03",
    at: "2026-03-03T21:59:59Z",
    labels: ["z"],
  },
  {
    id: 5,
    name: "echo",
    note: null,
    status: "open",
    tag: null,
    qty: 20,
    amount: 50,
    day: "2026-03-04",
    at: "2026-03-03T22:00:00Z",
    labels: null,
  },
  {
    id: 6,
    name: "foxtrot",
    note: "Gift card",
    status: "shipped",
    tag: "blue",
    qty: 15,
    amount: 250,
    day: "2026-03-05",
    at: "2026-03-05T10:00:00Z",
    labels: ["y", "z"],
  },
  {
    id: 7,
    name: "golf",
    note: "plain",
    status: "paid",
    tag: "red",
    qty: 7,
    amount: 200,
    day: null,
    at: "2026-03-06T10:00:00Z",
    labels: ["x", "z"],
  },
  {
    id: 8,
    name: "hotel",
    note: null,
    status: "open",
    tag: "blue",
    qty: null,
    amount: 120,
    day: "2026-03-02",
    at: "2026-03-07T10:00:00Z",
    labels: ["y"],
  },
];

export interface ConformanceGroup {
  value: string;
  count: number;
  amount: number;
}

export interface ConformanceCase {
  name: string;
  query: Partial<QueryState>;
  ids?: number[];
  groups?: ConformanceGroup[];
}

export interface ConformanceResult {
  ids?: number[];
  count?: number;
  amount?: number;
  groups?: ConformanceGroup[];
}

function where(...filters: Filter[]): Partial<QueryState> {
  return { filters };
}

function pair(
  field: string,
  op: "between" | "not_between",
  min: string | null,
  max: string | null,
): Filter {
  return { field, op, min, max };
}

export const CONFORMANCE_CASES: ConformanceCase[] = [
  { name: "no filter", query: {}, ids: [1, 2, 3, 4, 5, 6, 7, 8] },
  {
    name: "text eq is exact",
    query: where({ field: "note", op: "eq", value: "plain" }),
    ids: [7],
  },
  {
    name: "text neq keeps blanks on a nullable field",
    query: where({ field: "note", op: "neq", value: "plain" }),
    ids: [1, 2, 3, 4, 5, 6, 8],
  },
  {
    name: "text neq on a field that is never blank",
    query: where({ field: "name", op: "neq", value: "alpha" }),
    ids: [2, 3, 4, 5, 6, 7, 8],
  },
  {
    name: "text contains ignores case",
    query: where({ field: "note", op: "contains", value: "gift" }),
    ids: [1, 3, 6],
  },
  {
    name: "text not_contains keeps blanks on a nullable field",
    query: where({ field: "note", op: "not_contains", value: "gift" }),
    ids: [2, 4, 5, 7, 8],
  },
  {
    name: "text starts_with",
    query: where({ field: "note", op: "starts_with", value: "gift" }),
    ids: [1, 6],
  },
  {
    name: "text ends_with",
    query: where({ field: "note", op: "ends_with", value: "gift" }),
    ids: [3],
  },
  {
    name: "text blank",
    query: where({ field: "note", op: "blank" }),
    ids: [2, 5, 8],
  },
  {
    name: "text not_blank",
    query: where({ field: "note", op: "not_blank" }),
    ids: [1, 3, 4, 6, 7],
  },
  {
    name: "number eq",
    query: where({ field: "qty", op: "eq", value: "10" }),
    ids: [2],
  },
  {
    name: "number neq keeps blanks on a nullable field",
    query: where({ field: "qty", op: "neq", value: "10" }),
    ids: [1, 3, 4, 5, 6, 7, 8],
  },
  {
    name: "number neq on a field that is never blank",
    query: where({ field: "amount", op: "neq", value: "200" }),
    ids: [1, 3, 4, 5, 6, 8],
  },
  {
    name: "number gt",
    query: where({ field: "qty", op: "gt", value: "7" }),
    ids: [2, 5, 6],
  },
  {
    name: "number gte",
    query: where({ field: "qty", op: "gte", value: "7" }),
    ids: [2, 5, 6, 7],
  },
  {
    name: "number lt",
    query: where({ field: "qty", op: "lt", value: "7" }),
    ids: [1, 4],
  },
  {
    name: "number lte",
    query: where({ field: "qty", op: "lte", value: "7" }),
    ids: [1, 4, 7],
  },
  {
    name: "number between includes both ends",
    query: where(pair("qty", "between", "5", "15")),
    ids: [1, 2, 6, 7],
  },
  {
    name: "number not_between keeps blanks on a nullable field",
    query: where(pair("qty", "not_between", "5", "15")),
    ids: [3, 4, 5, 8],
  },
  {
    name: "number not_between on a field that is never blank",
    query: where(pair("amount", "not_between", "100", "200")),
    ids: [4, 5, 6],
  },
  {
    name: "number between with no upper end",
    query: where(pair("qty", "between", "10", null)),
    ids: [2, 5, 6],
  },
  {
    name: "number between with no lower end",
    query: where(pair("qty", "between", null, "5")),
    ids: [1, 4],
  },
  {
    name: "number not_between with no upper end",
    query: where(pair("qty", "not_between", "10", null)),
    ids: [1, 3, 4, 7, 8],
  },
  {
    name: "number blank",
    query: where({ field: "qty", op: "blank" }),
    ids: [3, 8],
  },
  {
    name: "number not_blank",
    query: where({ field: "qty", op: "not_blank" }),
    ids: [1, 2, 4, 5, 6, 7],
  },
  {
    name: "date eq is the plain date",
    query: where({ field: "day", op: "eq", value: "2026-03-02" }),
    ids: [2, 8],
  },
  {
    name: "date neq keeps blanks on a nullable field",
    query: where({ field: "day", op: "neq", value: "2026-03-02" }),
    ids: [1, 3, 4, 5, 6, 7],
  },
  {
    name: "date gt",
    query: where({ field: "day", op: "gt", value: "2026-03-03" }),
    ids: [5, 6],
  },
  {
    name: "date lte",
    query: where({ field: "day", op: "lte", value: "2026-03-02" }),
    ids: [1, 2, 8],
  },
  {
    name: "date between",
    query: where(pair("day", "between", "2026-03-02", "2026-03-03")),
    ids: [2, 4, 8],
  },
  {
    name: "date not_between keeps blanks on a nullable field",
    query: where(pair("day", "not_between", "2026-03-02", "2026-03-03")),
    ids: [1, 3, 5, 6, 7],
  },
  {
    name: "date blank",
    query: where({ field: "day", op: "blank" }),
    ids: [3, 7],
  },
  {
    name: "a day on a datetime is the calendar day in the grid's zone",
    query: where({ field: "at", op: "eq", value: "2026-03-03" }),
    ids: [2, 3, 4],
  },
  {
    name: "a day on a datetime, neq",
    query: where({ field: "at", op: "neq", value: "2026-03-03" }),
    ids: [1, 5, 6, 7, 8],
  },
  {
    name: "a day on a datetime, gt is after the whole day",
    query: where({ field: "at", op: "gt", value: "2026-03-03" }),
    ids: [5, 6, 7, 8],
  },
  {
    name: "a day on a datetime, gte",
    query: where({ field: "at", op: "gte", value: "2026-03-04" }),
    ids: [5, 6, 7, 8],
  },
  {
    name: "a day on a datetime, lt is before the day starts",
    query: where({ field: "at", op: "lt", value: "2026-03-03" }),
    ids: [1],
  },
  {
    name: "a day on a datetime, lte holds the whole day",
    query: where({ field: "at", op: "lte", value: "2026-03-02" }),
    ids: [1],
  },
  {
    name: "days on a datetime, between holds both whole days",
    query: where(pair("at", "between", "2026-03-03", "2026-03-04")),
    ids: [2, 3, 4, 5],
  },
  {
    name: "days on a datetime, not_between",
    query: where(pair("at", "not_between", "2026-03-03", "2026-03-05")),
    ids: [1, 7, 8],
  },
  {
    name: "days on a datetime, between with no upper end",
    query: where(pair("at", "between", "2026-03-06", null)),
    ids: [7, 8],
  },
  {
    name: "choice in",
    query: where({ field: "status", op: "in", values: ["open", "shipped"] }),
    ids: [1, 4, 5, 6, 8],
  },
  {
    name: "choice none_of",
    query: where({ field: "status", op: "none_of", values: ["paid"] }),
    ids: [1, 4, 5, 6, 8],
  },
  {
    name: "choice in a value or blank",
    query: where({ field: "tag", op: "in", values: ["red", null] }),
    ids: [1, 3, 4, 5, 7],
  },
  {
    name: "choice none_of keeps blanks on a nullable field",
    query: where({ field: "tag", op: "none_of", values: ["red"] }),
    ids: [2, 3, 5, 6, 8],
  },
  {
    name: "choice none_of a value and blank",
    query: where({ field: "tag", op: "none_of", values: ["red", null] }),
    ids: [2, 6, 8],
  },
  {
    name: "choice blank",
    query: where({ field: "tag", op: "blank" }),
    ids: [3, 5],
  },
  {
    name: "choice not_blank",
    query: where({ field: "tag", op: "not_blank" }),
    ids: [1, 2, 4, 6, 7, 8],
  },
  {
    name: "array in is any overlap",
    query: where({ field: "labels", op: "in", values: ["x", "z"] }),
    ids: [1, 2, 4, 6, 7],
  },
  {
    name: "array all_of",
    query: where({ field: "labels", op: "all_of", values: ["x", "z"] }),
    ids: [7],
  },
  {
    name: "array none_of keeps blanks on a nullable field",
    query: where({ field: "labels", op: "none_of", values: ["x"] }),
    ids: [3, 4, 5, 6, 8],
  },
  {
    name: "array blank",
    query: where({ field: "labels", op: "blank" }),
    ids: [3, 5],
  },
  {
    name: "filters combine with and",
    query: where(
      { field: "status", op: "in", values: ["paid"] },
      { field: "qty", op: "not_blank" },
    ),
    ids: [2, 7],
  },
  {
    name: "match any",
    query: {
      combine: "or",
      filters: [
        { field: "status", op: "in", values: ["shipped"] },
        { field: "qty", op: "gt", value: "15" },
      ],
    },
    ids: [4, 5, 6],
  },
  {
    name: "match any keeps a between whole",
    query: {
      combine: "or",
      filters: [
        { field: "status", op: "in", values: ["open"] },
        pair("amount", "between", "200", "250"),
      ],
    },
    ids: [1, 2, 5, 6, 7, 8],
  },
  {
    name: "search matches any search field, ignoring case",
    query: { search: "GIFT" },
    ids: [1, 3, 6],
  },
  {
    name: "search words may sit in different fields",
    query: { search: "alpha gift" },
    ids: [1],
  },
  {
    name: "search words match in either order",
    query: { search: "gift alpha" },
    ids: [1],
  },
  {
    name: "a search word found in no field excludes the row",
    query: { search: "gift zulu" },
    ids: [],
  },
  {
    name: "extra spaces between and around search words are ignored",
    query: { search: "   gift    alpha  " },
    ids: [1],
  },
  {
    name: "a numeric search word matches a number field by equality, not as a substring",
    query: { search: "gift 5" },
    ids: [1],
  },
  {
    name: "a search word that is no number skips the number fields",
    query: { search: "rush" },
    ids: [4],
  },
  {
    name: "a numeric search word and a text word each find their field",
    query: { search: "card 15" },
    ids: [6],
  },
  {
    name: "a tie in the sort is broken by the key, in the sort's direction",
    query: { sort: [{ field: "status", direction: "asc" }] },
    ids: [1, 5, 8, 2, 3, 7, 4, 6],
  },
  {
    name: "a descending tie is broken by the key descending",
    query: { sort: [{ field: "status", direction: "desc" }] },
    ids: [6, 4, 7, 3, 2, 8, 5, 1],
  },
  {
    name: "a second sort orders within the first",
    query: {
      sort: [
        { field: "amount", direction: "desc" },
        { field: "name", direction: "asc" },
      ],
    },
    ids: [4, 6, 2, 7, 3, 8, 1, 5],
  },
  {
    name: "datetime sort",
    query: { sort: [{ field: "at", direction: "desc" }] },
    ids: [8, 7, 6, 5, 4, 3, 2, 1],
  },
  {
    name: "groups count and total each value",
    query: { group: ["status"] },
    groups: [
      { value: "open", count: 3, amount: 270 },
      { value: "paid", count: 3, amount: 550 },
      { value: "shipped", count: 2, amount: 550 },
    ],
  },
  {
    name: "groups follow the filters",
    query: {
      group: ["status"],
      filters: [{ field: "qty", op: "gte", value: "10" }],
    },
    groups: [
      { value: "shipped", count: 1, amount: 250 },
      { value: "open", count: 1, amount: 50 },
      { value: "paid", count: 1, amount: 200 },
    ],
  },
];

export function toConformanceQuery(
  def: BaseGridDef,
  query: Partial<QueryState>,
): QueryState {
  return {
    filters: [],
    combine: "and",
    search: null,
    sort: def.defaultSort,
    group: [],
    cursor: null,
    ...query,
  };
}

function sumAmount(ids: number[]): number {
  return CONFORMANCE_ROWS.filter((row) => ids.includes(Number(row.id))).reduce(
    (sum, row) => sum + Number(row.amount),
    0,
  );
}

export function resolveConformanceResult(
  item: ConformanceCase,
): ConformanceResult {
  if (item.groups) {
    return { groups: sortConformanceGroups(item.groups) };
  }
  const ids = item.ids ?? [];
  return { ids, count: ids.length, amount: sumAmount(ids) };
}

async function listAllIds(
  source: DataSource,
  query: QueryState,
  signal: AbortSignal,
): Promise<number[]> {
  const ids: number[] = [];
  let cursor: string | null = null;
  do {
    const page = await source.fetchPage(
      { ...query, cursor },
      CONFORMANCE_PAGE_SIZE,
      signal,
    );
    ids.push(...page.rows.map((row) => Number(row.id)));
    cursor = page.nextCursor;
  } while (cursor !== null);
  return ids;
}

function toConformanceGroup(header: GroupHeader): ConformanceGroup {
  return {
    value: header.value,
    count: header.count,
    amount: header.sums?.amount ?? 0,
  };
}

// Groups of equal size have no order the contract fixes, so they are compared largest first, then by value.
function sortConformanceGroups(groups: ConformanceGroup[]): ConformanceGroup[] {
  return [...groups].sort(
    (a, b) => b.count - a.count || a.value.localeCompare(b.value),
  );
}

export function normalizeConformanceResult(
  result: ConformanceResult,
): ConformanceResult {
  return result.groups
    ? { groups: sortConformanceGroups(result.groups) }
    : result;
}

// Every source answers the same cases: pages are walked three rows at a time, so the keyset is part of what is checked.
export async function runConformanceCase(
  source: DataSource,
  item: ConformanceCase,
  signal: AbortSignal = new AbortController().signal,
): Promise<ConformanceResult> {
  const query = toConformanceQuery(CONFORMANCE_DEF, item.query);
  if (item.groups) {
    const result = await source.fetchGroups(query, signal);
    return normalizeConformanceResult({
      groups: result.groups.map(toConformanceGroup),
    });
  }
  const [ids, count, totals] = await Promise.all([
    listAllIds(source, query, signal),
    source.fetchCount(query, true, signal),
    source.fetchTotals(query, signal),
  ]);
  const amount = totals.find((total) => total.field === "amount");
  return {
    ids,
    count: count.count,
    amount: amount?.available ? amount.sum : undefined,
  };
}
