import type {
  DataSource,
  GroupHeader,
  LaneCount,
  OptionSearch,
} from "./data-source.ts";
import {
  DEFAULT_EDIT_LIMIT,
  type CellEdit,
  type EditFailure,
} from "./edits.ts";
import type { BaseGridDef, FieldOption, GridRow } from "./grid-def.ts";
import { MOVE_WRITES_MAX } from "./move-check.ts";
import { SourceError } from "./problems.ts";
import { BLANK_GROUP } from "./query-object.ts";
import { FILTER_MAX, type Filter, type QueryState } from "./query-state.ts";
import type { MoveWrite } from "./reorder.ts";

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
  sorts: ["id", "name", "note", "status", "amount", "at"],
  groups: ["status", "tag", "name", "note"],
  fields: [
    { key: "id", label: "Id", type: "integer" },
    { key: "name", label: "Name", type: "text" },
    {
      key: "note",
      label: "Note",
      type: "text",
      nullable: true,
    },
    {
      key: "status",
      label: "Status",
      type: "enum",
      options: toOptions(STATUSES),
      digitGrouping: true,
    },
    {
      key: "tag",
      label: "Tag",
      type: "enum",
      nullable: true,
      options: toOptions(TAGS),
      digitGrouping: true,
    },
    { key: "qty", label: "Qty", type: "integer", nullable: true },
    { key: "amount", label: "Amount", type: "money" },
    { key: "day", label: "Day", type: "date", nullable: true },
    { key: "at", label: "At", type: "datetime" },
    {
      key: "labels",
      label: "Labels",
      type: "array",
      nullable: true,
      options: toOptions(LABELS),
    },
    { key: "ref", label: "Ref", type: "id" },
    { key: "weight", label: "Weight", type: "decimal", nullable: true },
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
    "ref",
  ],
  defaultSort: [{ field: "id", direction: "asc" }],
  totalFields: ["amount", "weight"],
  searchFields: ["name", "note", "qty"],
  laneField: "status",
  reorderField: "rank",
};

export const CONFORMANCE_TRANSITIONS: [string, string][] = [
  ["open", "paid"],
  ["paid", "shipped"],
];

const WEIGHTS = [0.1, 0.2, null, 1.5, 0.25, 2, null, 0.05, 0.1, 0.2, null];

export function toConformanceRef(id: number): string {
  return `018f4b5e-0000-7000-8000-${String(id).padStart(12, "0")}`;
}

const ROWS: GridRow[] = [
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
  {
    id: 9,
    name: "Alpha",
    note: "",
    status: "open",
    tag: "",
    qty: 1,
    amount: 10,
    day: "2026-03-10",
    at: "2026-03-10T08:00:00Z",
    labels: ["x"],
  },
  {
    id: 10,
    name: "Ångström 😀",
    note: null,
    status: "paid",
    tag: "red",
    qty: null,
    amount: 20,
    day: null,
    at: "2026-03-10T09:00:00Z",
    labels: null,
  },
  {
    id: 11,
    name: "",
    note: "star*",
    status: "shipped",
    tag: null,
    qty: 3,
    amount: 30,
    day: "2026-03-11",
    at: "2026-03-11T08:00:00Z",
    labels: ["y"],
  },
];

export const CONFORMANCE_ROWS: GridRow[] = ROWS.map((row, at) => ({
  ...row,
  ref: toConformanceRef(Number(row.id)),
  weight: WEIGHTS[at],
  rank: Number(row.id),
}));

const PAIRED_SIZES = Array.from({ length: 199 }, (_, at) => at + 11);
const SINGLE_SIZES = [9, 10];

export const CONFORMANCE_GROUP_DEF: BaseGridDef = {
  id: "conformance_groups",
  sorts: ["id"],
  groups: ["size"],
  fields: [
    { key: "id", label: "Id", type: "integer" },
    {
      key: "size",
      label: "Size",
      type: "integer",
      options: toOptions(
        [...SINGLE_SIZES, ...PAIRED_SIZES].map((size) => String(size)),
      ),
      digitGrouping: true,
    },
    { key: "amount", label: "Amount", type: "money" },
  ],
  filters: ["size"],
  defaultSort: [{ field: "id", direction: "asc" }],
  totalFields: ["amount"],
};

// 199 sizes hold two rows and 9 and 10 one each, so the 200th and 201st groups tie on count, and number order keeps 9 where text order would keep "10".
export const CONFORMANCE_GROUP_ROWS: GridRow[] = [
  ...PAIRED_SIZES.flatMap((size) => [size, size]),
  ...SINGLE_SIZES,
].map((size, at) => ({ id: at + 1, size, amount: size }));

export interface ConformanceGroup {
  value: string;
  count: number;
  amount: number;
}

export interface ConformanceFacet {
  value: string;
  count: number;
}

export interface ConformanceProblem {
  code: string;
  params: Record<string, unknown>;
}

export interface ConformanceCase {
  name: string;
  query: Partial<QueryState>;
  ids?: number[];
  groups?: ConformanceGroup[];
  facets?: { field: string; buckets: ConformanceFacet[] };
  options?: { field: string; search: OptionSearch; found: FieldOption[] };
  row?: GridRow;
  key?: string;
  laneCounts?: LaneCount[];
  laneRows?: { limit: number; lanes: ConformanceLane[] };
  weight?: number;
  move?: MoveWrite[];
  laneChange?: MoveWrite[];
  edits?: unknown;
  failures?: EditFailure[];
  saved?: true;
  problem?: ConformanceProblem;
  unsupported?: ConformanceProblem;
}

export interface ConformanceResult {
  ids?: number[];
  count?: number;
  amount?: number;
  weight?: number;
  groups?: ConformanceGroup[];
  facets?: ConformanceFacet[];
  options?: FieldOption[];
  row?: GridRow;
  laneCounts?: LaneCount[];
  laneRows?: ConformanceLane[];
  problem?: ConformanceProblem;
  held?: ConformanceHeld[];
  failures?: EditFailure[];
  saved?: true;
}

// A lane's first page comes from the one lane rows request, the rest from paging that lane on from its cursor.
export interface ConformanceLane {
  lane: string;
  first: number[];
  rest: number[];
}

export interface ConformanceHeld {
  id: number;
  name: string;
  status: string;
  rank: number;
}

export const CONFORMANCE_GROUP_CASES: ConformanceCase[] = [
  {
    name: "past the group limit a tie on count keeps the value first in the field's own sort order",
    query: { group: ["size"] },
    groups: [
      ...PAIRED_SIZES.map((size) => ({
        value: String(size),
        count: 2,
        amount: size * 2,
      })),
      { value: "9", count: 1, amount: 9 },
    ],
  },
];

export function isMoveCase(item: ConformanceCase): boolean {
  return item.move !== undefined || item.laneChange !== undefined;
}

export function isEditCase(item: ConformanceCase): boolean {
  return item.edits !== undefined;
}

export function isWriteCase(item: ConformanceCase): boolean {
  return isMoveCase(item) || isEditCase(item);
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
  { name: "no filter", query: {}, ids: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  { name: "a row read by its key", query: {}, key: "7", ids: [7] },
  {
    name: "a row read by its key spelled with a leading zero",
    query: {},
    key: "07",
    ids: [7],
  },
  {
    name: "a row read by a key no row holds is not found",
    query: {},
    key: "99",
    ids: [],
  },
  {
    name: "a row read by a key that cannot be a key is not found",
    query: {},
    key: "x",
    ids: [],
  },
  {
    name: "text eq is exact",
    query: where({ field: "note", op: "eq", value: "plain" }),
    ids: [7],
  },
  {
    name: "text neq keeps blanks on a nullable field",
    query: where({ field: "note", op: "neq", value: "plain" }),
    ids: [1, 2, 3, 4, 5, 6, 8, 9, 10, 11],
  },
  {
    name: "text neq on a field that is never blank",
    query: where({ field: "name", op: "neq", value: "alpha" }),
    ids: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  },
  {
    name: "text contains ignores case",
    query: where({ field: "note", op: "contains", value: "gift" }),
    ids: [1, 3, 6],
  },
  {
    name: "text not_contains keeps blanks on a nullable field",
    query: where({ field: "note", op: "not_contains", value: "gift" }),
    ids: [2, 4, 5, 7, 8, 9, 10, 11],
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
    name: "a % in a text match is literal",
    query: where({ field: "note", op: "contains", value: "%" }),
    ids: [],
  },
  {
    name: "an _ in a text match is literal",
    query: where({ field: "note", op: "contains", value: "_" }),
    ids: [],
  },
  {
    name: "options are a field's values that are not blank, in label order",
    query: {},
    options: {
      field: "note",
      search: {},
      found: toOptions([
        "Gift card",
        "gift wrap",
        "no gift",
        "plain",
        "rush",
        "star*",
      ]),
    },
  },
  {
    name: "options match the typed text by case folding",
    query: {},
    options: {
      field: "note",
      search: { query: "GI" },
      found: toOptions(["Gift card", "gift wrap", "no gift"]),
    },
  },
  {
    name: "an _ in an option search is literal",
    query: {},
    options: { field: "note", search: { query: "f_" }, found: [] },
  },
  {
    name: "a page carries each value type in its one wire form",
    query: {},
    row: {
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
      ref: toConformanceRef(2),
      weight: 0.2,
    },
  },
  {
    name: "options asked by value are the values that exist, in label order",
    query: {},
    options: {
      field: "note",
      search: { values: ["rush", "plain", "nope"] },
      found: toOptions(["plain", "rush"]),
    },
  },
  {
    name: "text blank",
    query: where({ field: "note", op: "blank" }),
    ids: [2, 5, 8, 9, 10],
  },
  {
    name: "text not_blank",
    query: where({ field: "note", op: "not_blank" }),
    ids: [1, 3, 4, 6, 7, 11],
  },
  {
    name: "number eq",
    query: where({ field: "qty", op: "eq", value: "10" }),
    ids: [2],
  },
  {
    name: "number neq keeps blanks on a nullable field",
    query: where({ field: "qty", op: "neq", value: "10" }),
    ids: [1, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  },
  {
    name: "number neq on a field that is never blank",
    query: where({ field: "amount", op: "neq", value: "200" }),
    ids: [1, 3, 4, 5, 6, 8, 9, 10, 11],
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
    ids: [1, 4, 9, 11],
  },
  {
    name: "number lte",
    query: where({ field: "qty", op: "lte", value: "7" }),
    ids: [1, 4, 7, 9, 11],
  },
  {
    name: "number between includes both ends",
    query: where(pair("qty", "between", "5", "15")),
    ids: [1, 2, 6, 7],
  },
  {
    name: "number not_between keeps blanks on a nullable field",
    query: where(pair("qty", "not_between", "5", "15")),
    ids: [3, 4, 5, 8, 9, 10, 11],
  },
  {
    name: "number not_between on a field that is never blank",
    query: where(pair("amount", "not_between", "100", "200")),
    ids: [4, 5, 6, 9, 10, 11],
  },
  {
    name: "number between with no upper end",
    query: where(pair("qty", "between", "10", null)),
    ids: [2, 5, 6],
  },
  {
    name: "number between with no lower end",
    query: where(pair("qty", "between", null, "5")),
    ids: [1, 4, 9, 11],
  },
  {
    name: "number not_between with no upper end",
    query: where(pair("qty", "not_between", "10", null)),
    ids: [1, 3, 4, 7, 8, 9, 10, 11],
  },
  {
    name: "number blank",
    query: where({ field: "qty", op: "blank" }),
    ids: [3, 8, 10],
  },
  {
    name: "number not_blank",
    query: where({ field: "qty", op: "not_blank" }),
    ids: [1, 2, 4, 5, 6, 7, 9, 11],
  },
  {
    name: "date eq is the plain date",
    query: where({ field: "day", op: "eq", value: "2026-03-02" }),
    ids: [2, 8],
  },
  {
    name: "date neq keeps blanks on a nullable field",
    query: where({ field: "day", op: "neq", value: "2026-03-02" }),
    ids: [1, 3, 4, 5, 6, 7, 9, 10, 11],
  },
  {
    name: "date gt",
    query: where({ field: "day", op: "gt", value: "2026-03-03" }),
    ids: [5, 6, 9, 11],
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
    ids: [1, 3, 5, 6, 7, 9, 10, 11],
  },
  {
    name: "date blank",
    query: where({ field: "day", op: "blank" }),
    ids: [3, 7, 10],
  },
  {
    name: "a day on a datetime is the calendar day in the grid's zone",
    query: where({ field: "at", op: "eq", value: "2026-03-03" }),
    ids: [2, 3, 4],
  },
  {
    name: "a day on a datetime, neq",
    query: where({ field: "at", op: "neq", value: "2026-03-03" }),
    ids: [1, 5, 6, 7, 8, 9, 10, 11],
  },
  {
    name: "a day on a datetime, gt is after the whole day",
    query: where({ field: "at", op: "gt", value: "2026-03-03" }),
    ids: [5, 6, 7, 8, 9, 10, 11],
  },
  {
    name: "a day on a datetime, gte",
    query: where({ field: "at", op: "gte", value: "2026-03-04" }),
    ids: [5, 6, 7, 8, 9, 10, 11],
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
    ids: [1, 7, 8, 9, 10, 11],
  },
  {
    name: "days on a datetime, between with no upper end",
    query: where(pair("at", "between", "2026-03-06", null)),
    ids: [7, 8, 9, 10, 11],
  },
  {
    name: "choice in",
    query: where({ field: "status", op: "in", values: ["open", "shipped"] }),
    ids: [1, 4, 5, 6, 8, 9, 11],
  },
  {
    name: "choice none_of",
    query: where({ field: "status", op: "none_of", values: ["paid"] }),
    ids: [1, 4, 5, 6, 8, 9, 11],
  },
  {
    name: "choice in a value or blank",
    query: where({ field: "tag", op: "in", values: ["red", null] }),
    ids: [1, 3, 4, 5, 7, 9, 10, 11],
  },
  {
    name: "choice none_of keeps blanks on a nullable field",
    query: where({ field: "tag", op: "none_of", values: ["red"] }),
    ids: [2, 3, 5, 6, 8, 9, 11],
  },
  {
    name: "choice none_of a value and blank",
    query: where({ field: "tag", op: "none_of", values: ["red", null] }),
    ids: [2, 6, 8],
  },
  {
    name: "choice blank",
    query: where({ field: "tag", op: "blank" }),
    ids: [3, 5, 9, 11],
  },
  {
    name: "choice not_blank",
    query: where({ field: "tag", op: "not_blank" }),
    ids: [1, 2, 4, 6, 7, 8, 10],
  },
  {
    name: "array in is any overlap",
    query: where({ field: "labels", op: "in", values: ["x", "z"] }),
    ids: [1, 2, 4, 6, 7, 9],
  },
  {
    name: "array all_of",
    query: where({ field: "labels", op: "all_of", values: ["x", "z"] }),
    ids: [7],
  },
  {
    name: "array none_of keeps blanks on a nullable field",
    query: where({ field: "labels", op: "none_of", values: ["x"] }),
    ids: [3, 4, 5, 6, 8, 10, 11],
  },
  {
    name: "array blank",
    query: where({ field: "labels", op: "blank" }),
    ids: [3, 5, 10],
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
    ids: [4, 5, 6, 11],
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
    ids: [1, 2, 5, 6, 7, 8, 9],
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
    ids: [1, 5, 8, 9, 2, 3, 7, 10, 4, 6, 11],
  },
  {
    name: "a descending tie is broken by the key descending",
    query: { sort: [{ field: "status", direction: "desc" }] },
    ids: [11, 6, 4, 10, 7, 3, 2, 9, 8, 5, 1],
  },
  {
    name: "a second sort orders within the first",
    query: {
      sort: [
        { field: "amount", direction: "desc" },
        { field: "name", direction: "asc" },
      ],
    },
    ids: [4, 6, 2, 7, 3, 8, 1, 5, 11, 10, 9],
  },
  {
    name: "datetime sort",
    query: { sort: [{ field: "at", direction: "desc" }] },
    ids: [11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1],
  },
  {
    name: "groups count and total each value",
    query: { group: ["status"] },
    groups: [
      { value: "open", count: 4, amount: 280 },
      { value: "paid", count: 4, amount: 570 },
      { value: "shipped", count: 3, amount: 580 },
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
  {
    name: "text sorts by code point: empty text, then capitals, then lowercase, then accented letters",
    query: { sort: [{ field: "name", direction: "asc" }] },
    ids: [11, 9, 1, 2, 3, 4, 5, 6, 7, 8, 10],
  },
  {
    name: "a descending text sort is the code-point order reversed",
    query: { sort: [{ field: "name", direction: "desc" }] },
    ids: [10, 8, 7, 6, 5, 4, 3, 2, 1, 9, 11],
  },
  {
    name: "blanks sort last ascending, empty text sorts as text, and pages continue past the blanks",
    query: { sort: [{ field: "note", direction: "asc" }] },
    ids: [9, 6, 1, 3, 7, 4, 11, 2, 5, 8, 10],
  },
  {
    name: "blanks sort first descending",
    query: { sort: [{ field: "note", direction: "desc" }] },
    ids: [10, 8, 5, 2, 11, 4, 7, 3, 1, 6, 9],
  },
  {
    name: "a text match folds the case of an accented letter",
    query: where({ field: "name", op: "contains", value: "ÅNG" }),
    ids: [10],
  },
  {
    name: "a text match finds an emoji",
    query: where({ field: "name", op: "contains", value: "😀" }),
    ids: [10],
  },
  {
    name: "a * in a search is a literal character, refused where it cannot be one",
    query: { search: "ar*" },
    ids: [11],
    unsupported: {
      code: "unsupported_character",
      params: { character: "*" },
    },
  },
  {
    name: "a wall time with no offset is in the grid's zone",
    query: where({ field: "at", op: "gte", value: "2026-03-10T10:00:00" }),
    ids: [9, 10, 11],
  },
  {
    name: "a wall time a second later leaves out the row at that instant",
    query: where({ field: "at", op: "gte", value: "2026-03-10T10:00:01" }),
    ids: [10, 11],
  },
  {
    name: "an uppercase UUID finds its row",
    query: where({
      field: "ref",
      op: "in",
      values: [toConformanceRef(10).toUpperCase()],
    }),
    ids: [10],
  },
  {
    name: "a decimal total is the exact sum",
    query: where({
      field: "ref",
      op: "in",
      values: [toConformanceRef(1), toConformanceRef(2)],
    }),
    ids: [1, 2],
    weight: 0.3,
  },
  {
    name: "a facet holds null and empty text in one blank bucket, after a value of the same count",
    query: {},
    facets: {
      field: "tag",
      buckets: [
        { value: "red", count: 4 },
        { value: BLANK_GROUP, count: 4 },
        { value: "blue", count: 3 },
      ],
    },
  },
  {
    name: "one grouped count answers every lane under the other filters, the lane filter giving way to the lanes asked for",
    query: where(
      { field: "status", op: "in", values: ["open"] },
      { field: "tag", op: "in", values: ["red"] },
    ),
    laneCounts: [
      { lane: "open", count: 1 },
      { lane: "paid", count: 2 },
      { lane: "shipped", count: 1 },
    ],
  },
  {
    name: "one request reads every lane's first page under the other filters, and each lane pages on past its blanks from its own cursor",
    query: {
      ...where(
        { field: "status", op: "in", values: ["open"] },
        { field: "name", op: "contains", value: "o" },
      ),
      sort: [{ field: "note", direction: "desc" }],
    },
    laneRows: {
      limit: 1,
      lanes: [
        { lane: "open", first: [8], rest: [5] },
        { lane: "paid", first: [2], rest: [7] },
        { lane: "shipped", first: [6], rest: [] },
      ],
    },
  },
  {
    name: "a filter on a field the def does not offer as a filter, as a scope sends it, reads by its field's filter type",
    query: where({ field: "weight", op: "gt", value: "0.15" }),
    ids: [2, 4, 5, 6, 10],
  },
  {
    name: "a scope's filter past the user's cap of filters reads, since the cap bounds only what the user picks",
    query: where(
      { field: "weight", op: "gt", value: "0.15" },
      ...Array.from({ length: FILTER_MAX }, () => ({
        field: "amount",
        op: "gte" as const,
        value: "0",
      })),
    ),
    ids: [2, 4, 5, 6, 10],
  },
  {
    name: "a filter on a field the def does not declare is an unknown field",
    query: where({ field: "colour", op: "eq", value: "red" }),
    problem: { code: "unknown_field", params: { field: "colour" } },
  },
  {
    name: "a move with no writes is an invalid value",
    query: {},
    move: [],
    problem: { code: "invalid_value", params: { field: "writes" } },
  },
  {
    name: "a move longer than core ever plans is an invalid value",
    query: {},
    move: Array.from({ length: MOVE_WRITES_MAX + 1 }, (_, at) => ({
      id: String(at + 1),
      expected: at + 1,
      rank: at + 1,
    })),
    problem: { code: "invalid_value", params: { field: "writes" } },
  },
  {
    name: "a move to a rank that does not print back exactly from a double is an invalid value",
    query: {},
    move: [{ id: "1", expected: 1, rank: 0.1 + 0.2 }],
    problem: { code: "invalid_value", params: { field: "writes" } },
  },
  {
    name: "a move that re-ranks a row outside the two units its spread can reach is an invalid value",
    query: {},
    move: [
      { id: "1", expected: 1, rank: 4.5 },
      { id: "8", expected: 8, rank: 4.6 },
    ],
    problem: { code: "invalid_value", params: { field: "writes" } },
  },
  {
    name: "a move that re-ranks rows out of their order is an invalid value",
    query: {},
    move: [
      { id: "1", expected: 1, rank: 4.5 },
      { id: "4", expected: 4, rank: 4.8 },
      { id: "5", expected: 5, rank: 4.6 },
    ],
    problem: { code: "invalid_value", params: { field: "writes" } },
  },
  {
    name: "a move that changes the lane of a row other than the moved one is an invalid value",
    query: {},
    move: [
      { id: "1", expected: 1, rank: 4.5 },
      { id: "4", expected: 4, rank: 4, lane: "paid" },
    ],
    problem: { code: "invalid_value", params: { field: "writes" } },
  },
  {
    name: "a move that writes no rank to a reorder field is an invalid value",
    query: {},
    laneChange: [{ id: "1", expected: 1, rank: null, lane: "paid" }],
    problem: { code: "invalid_value", params: { field: "writes" } },
  },
  {
    name: "a move that writes one row twice, under two spellings of its key, is an invalid id",
    query: {},
    move: [
      { id: "1", expected: 1, rank: 4.5 },
      { id: "001", expected: 1, rank: 4.6 },
    ],
    problem: { code: "invalid_value", params: { field: "id" } },
  },
  {
    name: "a move of a row whose id cannot be a key is refused as unknown_row",
    query: {},
    move: [
      { id: "x", expected: 1, rank: 4.5 },
      { id: "y", expected: 2, rank: 4.6 },
    ],
    problem: { code: "unknown_row", params: { id: "x" } },
  },
  {
    name: "a move beside a row whose id cannot be a key is refused as move_conflict",
    query: {},
    move: [
      { id: "1", expected: 1, rank: 4.5 },
      { id: "y", expected: 2, rank: 4.6 },
    ],
    problem: { code: "move_conflict", params: {} },
  },
  {
    name: "a move of a row that is not there is refused as unknown_row",
    query: {},
    move: [{ id: "99", expected: 99, rank: 1.5 }],
    problem: { code: "unknown_row", params: { id: "99" } },
  },
  {
    name: "a move beside a row that is not there is refused as move_conflict",
    query: {},
    move: [
      { id: "1", expected: 1, rank: 4.5 },
      { id: "99", expected: 99, rank: 99 },
    ],
    problem: { code: "move_conflict", params: {} },
  },
  {
    name: "a move whose rows no longer hold the ranks it read is refused as move_conflict and writes none of them",
    query: {},
    move: [
      { id: "1", expected: 1, rank: 4.5 },
      { id: "2", expected: 5, rank: 4.6 },
    ],
    problem: { code: "move_conflict", params: {} },
  },
  {
    name: "a move into a lane the transitions refuse is refused as transition_refused",
    query: {},
    move: [
      { id: "1", expected: 1, rank: 4.5, lane: "shipped" },
      { id: "4", expected: 4, rank: 4 },
    ],
    problem: { code: "transition_refused", params: { to: "shipped" } },
  },
  {
    name: "a lane change of a row that is not there is refused as unknown_row",
    query: {},
    laneChange: [{ id: "99", expected: 99, rank: 99, lane: "paid" }],
    problem: { code: "unknown_row", params: { id: "99" } },
  },
  {
    name: "a lane change whose row no longer holds the rank it read is refused as move_conflict",
    query: {},
    laneChange: [{ id: "1", expected: 2, rank: 2, lane: "paid" }],
    problem: { code: "move_conflict", params: {} },
  },
  {
    name: "a lane change the transitions refuse is refused as transition_refused",
    query: {},
    laneChange: [{ id: "1", expected: 1, rank: 1, lane: "shipped" }],
    problem: { code: "transition_refused", params: { to: "shipped" } },
  },
  {
    name: "a save that is not a list of cell edits is an invalid value",
    query: {},
    edits: { id: "1", field: "name", value: "a", expected: "alpha" },
    problem: { code: "invalid_value", params: { field: "edits" } },
  },
  {
    name: "a save longer than the edit limit is refused as too_many_edits",
    query: {},
    edits: Array.from({ length: DEFAULT_EDIT_LIMIT + 1 }, (_, at) => ({
      id: String(at + 1),
      field: "name",
      value: "a",
      expected: "a",
    })),
    problem: { code: "too_many_edits", params: { max: DEFAULT_EDIT_LIMIT } },
  },
  {
    name: "a save whose id cannot be a key is an invalid id",
    query: {},
    edits: [{ id: "x", field: "name", value: "a", expected: "alpha" }],
    problem: { code: "invalid_value", params: { field: "id" } },
  },
  {
    name: "a save that edits one cell twice, under two spellings of its key, is an invalid value of that field",
    query: {},
    edits: [
      { id: "1", field: "name", value: "a", expected: "alpha" },
      { id: "01", field: "name", value: "b", expected: "alpha" },
    ],
    problem: { code: "invalid_value", params: { field: "name" } },
  },
  {
    name: "a save whose expected value is not the shape its column stores is an invalid value of that field",
    query: {},
    edits: [{ id: "1", field: "qty", value: 6, expected: "5" }],
    problem: { code: "invalid_value", params: { field: "qty" } },
  },
  {
    name: "each cell of a save is refused by its first failing check, in core's order, and nothing is written",
    query: {},
    edits: [
      { id: "1", field: "ref", value: toConformanceRef(9), expected: null },
      { id: "1", field: "name", value: null, expected: "alpha" },
      { id: "1", field: "qty", value: 1.5, expected: 5 },
      { id: "1", field: "status", value: "shipped", expected: "open" },
      { id: "99", field: "name", value: "zulu", expected: "zulu" },
      { id: "2", field: "name", value: "zulu", expected: "alpha" },
      { id: "2", field: "status", value: "paid", expected: "paid" },
      { id: "1", field: "note", value: "", expected: "gift wrap" },
    ],
    failures: [
      {
        id: "1",
        field: "ref",
        code: "not_editable",
        params: { field: "ref" },
      },
      { id: "1", field: "name", code: "required", params: { field: "name" } },
      { id: "1", field: "qty", code: "wrong_type", params: { field: "qty" } },
      {
        id: "1",
        field: "status",
        code: "transition_refused",
        params: { field: "status", to: "shipped" },
      },
      {
        id: "99",
        field: "name",
        code: "unknown_row",
        params: { field: "name" },
      },
      {
        id: "2",
        field: "name",
        code: "conflict",
        params: { field: "name" },
        current: "bravo",
      },
    ],
  },
  {
    name: "a save whose every cell passes is saved",
    query: {},
    edits: [
      { id: "1", field: "name", value: "alpha", expected: "alpha" },
      { id: "2", field: "note", value: null, expected: "" },
      { id: "2", field: "status", value: "paid", expected: "paid" },
    ],
    saved: true,
  },
];

export const CONFORMANCE_EDITABLE = ["name", "note", "status", "qty", "day"];

const HELD: ConformanceHeld[] = CONFORMANCE_ROWS.map((row) => ({
  id: Number(row.id),
  name: String(row.name),
  status: String(row.status),
  rank: Number(row.rank),
}));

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

async function listAllIds(
  source: DataSource,
  query: QueryState,
  signal: AbortSignal,
  from: string | null = null,
): Promise<number[]> {
  const ids: number[] = [];
  let cursor = from;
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

function withWeight(weight: number | undefined): { weight?: number } {
  return weight === undefined ? {} : { weight };
}

// A source that cannot express a case refuses it with the case's unsupported problem; its suite names the codes it refuses with.
export function resolveConformanceResult(
  item: ConformanceCase,
  refuses: string[] = [],
): ConformanceResult {
  if (item.unsupported && refuses.includes(item.unsupported.code)) {
    return { problem: item.unsupported };
  }
  if (item.problem && isWriteCase(item)) {
    return { problem: item.problem, held: HELD };
  }
  if (item.failures) {
    return { failures: item.failures, held: HELD };
  }
  if (item.saved) {
    return { saved: true, held: HELD };
  }
  if (item.problem) {
    return { problem: item.problem };
  }
  if (item.facets) {
    return { facets: item.facets.buckets };
  }
  if (item.options) {
    return { options: item.options.found };
  }
  if (item.row) {
    return { row: item.row };
  }
  if (item.key !== undefined) {
    return { ids: item.ids ?? [] };
  }
  if (item.laneCounts) {
    return { laneCounts: item.laneCounts };
  }
  if (item.laneRows) {
    return { laneRows: item.laneRows.lanes };
  }
  if (item.groups) {
    return { groups: sortConformanceGroups(item.groups) };
  }
  const ids = item.ids ?? [];
  return {
    ids,
    count: ids.length,
    amount: sumAmount(ids),
    ...withWeight(item.weight),
  };
}

async function listHeld(
  source: DataSource,
  signal: AbortSignal,
): Promise<ConformanceHeld[]> {
  const query = toConformanceQuery(CONFORMANCE_DEF, {});
  const page = await source.fetchPage(query, ROWS.length, signal);
  return page.rows.map((row) => ({
    id: Number(row.id),
    name: String(row.name),
    status: String(row.status),
    rank: Number(row.rank),
  }));
}

// A save answers its refusal, its failed cells or that it saved, with the rows as they stand after it.
async function runEdit(
  source: DataSource,
  item: ConformanceCase,
  signal: AbortSignal,
): Promise<ConformanceResult> {
  try {
    const result = await source.saveEdits(item.edits as CellEdit[]);
    const held = await listHeld(source, signal);
    if (result.saved) {
      return { saved: true, held };
    }
    return { failures: result.failures, held };
  } catch (error) {
    if (error instanceof SourceError) {
      return {
        problem: { code: error.code, params: error.params },
        held: await listHeld(source, signal),
      };
    }
    throw error;
  }
}

// A refused move answers with the rows as they stand after it, so writing nothing is part of the answer.
async function runMove(
  source: DataSource,
  item: ConformanceCase,
  signal: AbortSignal,
): Promise<ConformanceResult> {
  try {
    if (item.move) {
      await source.reorderRow(item.move);
    }
    if (item.laneChange) {
      await source.changeLane(item.laneChange);
    }
    return { held: await listHeld(source, signal) };
  } catch (error) {
    if (error instanceof SourceError) {
      return {
        problem: { code: error.code, params: error.params },
        held: await listHeld(source, signal),
      };
    }
    throw error;
  }
}

async function listLaneRows(
  source: DataSource,
  query: QueryState,
  asked: NonNullable<ConformanceCase["laneRows"]>,
  signal: AbortSignal,
): Promise<ConformanceLane[]> {
  const lane = CONFORMANCE_DEF.laneField as string;
  const others = query.filters.filter((filter) => filter.field !== lane);
  const pages = await source.fetchLaneRows(
    query,
    asked.lanes.map((item) => item.lane),
    asked.limit,
    signal,
  );
  return Promise.all(
    pages.map(async (page) => ({
      lane: page.lane,
      first: page.rows.map((row) => Number(row.id)),
      rest:
        page.nextCursor === null
          ? []
          : await listAllIds(
              source,
              {
                ...query,
                filters: [
                  ...others,
                  { field: lane, op: "in", values: [page.lane] },
                ],
              },
              signal,
              page.nextCursor,
            ),
    })),
  );
}

async function getWireRow(
  source: DataSource,
  query: QueryState,
  id: GridRow[string],
  signal: AbortSignal,
): Promise<GridRow | undefined> {
  const page = await source.fetchPage(query, ROWS.length, signal);
  const row = page.rows.find((item) => item.id === id);
  return row
    ? Object.fromEntries(
        CONFORMANCE_DEF.fields.map((field) => [field.key, row[field.key]]),
      )
    : undefined;
}

async function runRead(
  source: DataSource,
  item: ConformanceCase,
  signal: AbortSignal,
): Promise<ConformanceResult> {
  const query = toConformanceQuery(CONFORMANCE_DEF, item.query);
  if (item.options) {
    const { field, search } = item.options;
    return { options: await source.fetchOptions(field, search, signal) };
  }
  if (item.row) {
    return { row: await getWireRow(source, query, item.row.id, signal) };
  }
  if (item.key !== undefined) {
    const found = await source.fetchRow(item.key, signal);
    return { ids: found ? [Number(found.id)] : [] };
  }
  if (item.facets) {
    const field = item.facets.field;
    const facets = await source.fetchFacets(query, [field], signal);
    return {
      facets: facets
        .filter((facet) => facet.field === field)
        .map(({ value, count }) => ({ value, count })),
    };
  }
  if (item.laneCounts) {
    return {
      laneCounts: await source.fetchLaneCounts(
        query,
        item.laneCounts.map((count) => count.lane),
        signal,
      ),
    };
  }
  if (item.laneRows) {
    return {
      laneRows: await listLaneRows(source, query, item.laneRows, signal),
    };
  }
  if (item.groups) {
    const result = await source.fetchGroups(query, signal);
    return normalizeConformanceResult({
      groups: result.groups.map(toConformanceGroup),
    });
  }
  const [ids, count, totals] = await Promise.all([
    listAllIds(source, query, signal),
    source.fetchCount(query, signal),
    source.fetchTotals(query, signal),
  ]);
  const amount = totals.find((total) => total.field === "amount");
  const weight = totals.find((total) => total.field === "weight");
  return {
    ids,
    count,
    amount: amount?.available ? amount.sum : undefined,
    ...withWeight(
      item.weight !== undefined && weight?.available ? weight.sum : undefined,
    ),
  };
}

// Every source answers the same cases: pages are walked three rows at a time, so the keyset is part of what is checked, and a refusal is part of the answer.
export async function runConformanceCase(
  source: DataSource,
  item: ConformanceCase,
  signal: AbortSignal = new AbortController().signal,
): Promise<ConformanceResult> {
  try {
    if (isEditCase(item)) {
      return await runEdit(source, item, signal);
    }
    if (isMoveCase(item)) {
      return await runMove(source, item, signal);
    }
    return await runRead(source, item, signal);
  } catch (error) {
    if (error instanceof SourceError) {
      return { problem: { code: error.code, params: error.params } };
    }
    throw error;
  }
}
