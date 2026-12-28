import { ALL_FEATURES, type DataSource } from "./data-source.ts";
import type { ValueFormat } from "./format.ts";
import type { BaseFieldDef, BaseGridDef } from "./grid-def.ts";
import { isGroupField, type DataSourceCapabilities } from "./capabilities.ts";
import type { FilterOp } from "./operators.ts";
import type { Availability } from "./query-actions.ts";

export const TEST_SEARCH_FIELDS = ["name", "number"];

const PLAIN_FIELDS: BaseFieldDef[] = [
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
];

// A test def offers every field as a filter and a sort, and every field that can group as a group, so a test exercises the contract rather than one def's choices.
export function offerAll(def: BaseGridDef): BaseGridDef {
  const keys = def.fields.map((field) => field.key);
  const groups = def.fields.filter(isGroupField).map((field) => field.key);
  return { ...def, filters: keys, sorts: keys, groups };
}

export const TEST_FORMAT: ValueFormat = { locale: "en", timeZone: "UTC" };

export const TEST_DEF: BaseGridDef = offerAll({
  id: "things",
  defaultSort: [{ field: "created_at", direction: "desc" }],
  laneField: "status",
  viewTypes: ["table", "list", "cards", "board"],
  totalFields: ["total", "number"],
  searchFields: TEST_SEARCH_FIELDS,
  fields: PLAIN_FIELDS,
});

export const UNTIERED = {
  combineOr: false,
  groupFields: [],
  thenByFields: [],
};

export function createTestSource(
  capabilities: DataSourceCapabilities,
  overrides: Partial<DataSource> = {},
): DataSource {
  const none = async () => [];
  return {
    capabilities,
    features: ALL_FEATURES,
    listRows: async () => ({ rows: [], nextCursor: null }),
    getRow: async () => null,
    getSummary: async (_query, includes) => ({
      ...(includes.includeCount ? { count: 0 } : {}),
      ...(includes.includeTotals ? { totals: [] } : {}),
    }),
    getLanes: async (_query, lanes, _limit, includes) => ({
      lanes: lanes.map((lane) => ({
        lane,
        rows: [],
        nextCursor: null,
        ...(includes.includeCounts ? { count: 0 } : {}),
      })),
      ...(includes.includeTransitions ? { transitions: [] } : {}),
    }),
    getOptions: none,
    listGroups: async () => ({ groups: [], truncated: false }),
    export: async () => undefined,
    moveRow: async ({ writes }) => writes.map(({ id }) => ({ id })),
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
