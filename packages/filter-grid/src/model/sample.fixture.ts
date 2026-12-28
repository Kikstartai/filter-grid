import type { BaseGridDef, GridRow } from "./grid-def.ts";
import type { QueryState } from "./query-state.ts";

const STATUSES = ["open", "paid", "shipped"];
const TAGS = ["red", "blue"];
const LABELS = ["x", "y", "z"];

function toOptions(values: string[]): { value: string; label: string }[] {
  return values.map((value) => ({ value, label: value }));
}

export const SAMPLE_DEF: BaseGridDef = {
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
  viewTypes: ["table", "list", "cards", "board"],
  reorderField: "rank",
};

function toSampleRef(id: number): string {
  return `018f4b5e-0000-7000-8000-${String(id).padStart(12, "0")}`;
}

const WEIGHTS = [0.1, 0.2, null, 1.5, 0.25, 2, null, 0.05, 0.1, 0.2, null];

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

export const SAMPLE_ROWS: GridRow[] = ROWS.map((row, at) => ({
  ...row,
  ref: toSampleRef(Number(row.id)),
  weight: WEIGHTS[at],
  rank: Number(row.id),
}));

export function toSampleQuery(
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
