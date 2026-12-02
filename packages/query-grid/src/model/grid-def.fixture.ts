import type { DataSource } from "./data-source.ts";
import type { BaseGridDef } from "./grid-def.ts";
import type { DataSourceCapabilities } from "./capabilities.ts";
import type { IndexDef } from "./grid-def.ts";
import type { FilterOp } from "./operators.ts";
import type { Availability } from "./query-actions.ts";

export const TEST_SEARCH_FIELDS = ["name", "number"];

export const TEST_INDEXES: IndexDef[] = [
  { filter: [], sort: ["created_at"] },
  { filter: [], sort: ["total"] },
  { filter: ["status"], sort: ["created_at"] },
  { filter: ["status"], sort: ["total"] },
  { filter: ["region"], sort: ["created_at"] },
];

export const TEST_DEF: BaseGridDef = {
  id: "things",
  defaultSort: [{ field: "created_at", direction: "desc" }],
  aggregateBy: ["status"],
  laneField: "status",
  totalFields: ["total", "number"],
  searchFields: TEST_SEARCH_FIELDS,
  fields: [
    { key: "id", label: "ID", type: "id" },
    { key: "number", label: "Number", type: "integer" },
    {
      key: "created_at",
      label: "Created",
      type: "datetime",
    },
    { key: "total", label: "Total", type: "money" },
    {
      key: "status",
      label: "Status",
      type: "enum",
      options: [
        { value: "open", label: "Open" },
        { value: "done", label: "Done" },
      ],
    },
    {
      key: "region",
      label: "Region",
      type: "enum",
      options: [
        { value: "north", label: "North" },
        { value: "south", label: "South" },
      ],
    },
    { key: "name", label: "Name", type: "text" },
    {
      key: "note",
      label: "Note",
      type: "text",
      nullable: true,
    },
  ],
};

export const UNTIERED = {
  narrowLimited: false,
  combineOr: false,
  isNarrowed: () => false,
  narrowBasis: () => "",
  groupFields: [],
  subgroupFields: [],
  thenByFields: [],
  sortOrders: [],
};

export function createTestSource(
  capabilities: DataSourceCapabilities,
  overrides: Partial<DataSource> = {},
): DataSource {
  const none = async () => [];
  return {
    capabilities,
    fetchPage: async () => ({ rows: [], nextCursor: null, hasNext: false }),
    fetchCount: async () => ({ count: 0, capped: false, source: "exact" }),
    fetchTotals: none,
    fetchFacets: none,
    fetchOptions: none,
    fetchGroups: async () => ({ groups: [], source: "live", truncated: false }),
    fetchNarrowed: async () => null,
    fetchLimits: async () => null,
    fetchExport: async () => "",
    fetchTransitions: none,
    changeLane: async (id) => ({ id }),
    reorderRow: none,
    saveEdits: async () => ({ saved: true, rows: [] }),
    matchesRow: () => true,
    ...overrides,
  };
}

export function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function listAvailableFields(
  availability: Availability,
  op: FilterOp,
): string[] {
  return Object.entries(availability.filters)
    .filter(([, ops]) =>
      ops.some((entry) => entry.op === op && entry.available),
    )
    .map(([key]) => key);
}

export function listAvailableOps(
  availability: Availability,
  key: string,
): FilterOp[] {
  return (availability.filters[key] ?? [])
    .filter((entry) => entry.available)
    .map((entry) => entry.op);
}
