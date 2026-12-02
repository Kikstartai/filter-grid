import {
  getField,
  resolveMaxValues,
  type BaseFieldDef,
  type BaseGridDef,
  type SortDirection,
} from "./grid-def.ts";
import {
  listFieldFilters,
  SORT_MAX,
  type Combinator,
  type Filter,
  type QueryState,
} from "./query-state.ts";
import { listAllowedOps, type DataSourceCapabilities } from "./capabilities.ts";
import { canExpandNoneOf } from "./filter-values.ts";
import {
  getOperatorValue,
  isLiteralOp,
  listFixedValues,
  resolveFilterType,
  type FilterOp,
} from "./operators.ts";

export type QueryAction =
  | { type: "setFilter"; filter: Filter; at?: number }
  | { type: "removeFilter"; field: string; at?: number }
  | {
      type: "removeFilterValue";
      field: string;
      at: number;
      value: string | null;
    }
  | { type: "setCombine"; combine: Combinator }
  | { type: "setGroup"; field: string | null }
  | { type: "setSubgroup"; field: string | null }
  | { type: "setSort"; field: string; direction: SortDirection }
  | { type: "addSort"; field: string; direction: SortDirection }
  | { type: "removeSort"; field: string }
  | { type: "resetSort" }
  | { type: "setSearch"; value: string }
  | { type: "clearSearch" }
  | { type: "reset" };

export type ReasonCode =
  | "filter_unindexed"
  | "sort_unindexed"
  | "then_by_unindexed"
  | "sort_limit"
  | "combine_unindexed"
  | "search_unindexed"
  | "group_unindexed"
  | "count_unindexed"
  | "totals_unindexed"
  | "facets_unindexed"
  | "edit_mode"
  | "unavailable";

export interface UnavailableReason {
  code: ReasonCode;
  field: string | null;
  op: FilterOp | null;
}

export interface OpAvailability {
  op: FilterOp;
  available: boolean;
  reason: UnavailableReason | null;
}

export interface Availability {
  filters: Record<string, OpAvailability[]>;
  sorts: string[];
  thenBy: string[];
  combineOr: boolean;
  groups: string[];
  subgroups: string[];
  search: boolean;
  exactCount: boolean;
  totals: boolean;
  facets: boolean;
}

export type AvailabilityTarget =
  | { type: "filter"; field: string; op: FilterOp }
  | { type: "sort"; field: string }
  | { type: "thenBy"; field: string }
  | { type: "combine" }
  | { type: "group"; field: string }
  | { type: "subgroup"; field: string }
  | { type: "search" }
  | { type: "exactCount" }
  | { type: "totals" }
  | { type: "facets" };

const PROBE = ["x", "y"];
const SEARCH_PROBE: QueryAction = { type: "setSearch", value: "xxx" };

export function defaultQuery(def: BaseGridDef): QueryState {
  return {
    filters: [],
    combine: "and",
    search: null,
    sort: def.defaultSort,
    group: [],
    cursor: null,
  };
}

// A probe stands for any value the control could send: a list one the fixed values keep a remainder of.
export function createProbeFilter(field: BaseFieldDef, op: FilterOp): Filter {
  const { key } = field;
  switch (getOperatorValue(op)) {
    case "one":
      return { field: key, op, value: "x" } as Filter;
    case "pair":
      return { field: key, op, min: "x", max: "y" } as Filter;
    case "list": {
      const [first] = listFixedValues(field) ?? PROBE;
      return { field: key, op, values: [first] } as Filter;
    }
    case "preset":
      return { field: key, op: "in_period", preset: "today" };
    case "none":
      return { field: key, op } as Filter;
  }
}

function isBoundFilter(def: BaseGridDef, filter: Filter): boolean {
  const field = getField(def, filter.field);
  const filterType = field ? resolveFilterType(field) : null;
  return (
    (filterType === "number" || filterType === "date") &&
    getOperatorValue(filter.op) !== "none"
  );
}

function replaceFilter(
  query: QueryState,
  filter: Filter,
  at: number,
): Filter[] {
  const target = listFieldFilters(query, filter.field)[at];
  return target
    ? query.filters.map((item) => (item === target ? filter : item))
    : [...query.filters, filter];
}

function dropFilters(
  query: QueryState,
  field: string,
  at: number | undefined,
): Filter[] {
  if (at === undefined) {
    return query.filters.filter((filter) => filter.field !== field);
  }
  const target = listFieldFilters(query, field)[at];
  return query.filters.filter((filter) => filter !== target);
}

function proposeRemove(
  def: BaseGridDef,
  query: QueryState,
  field: string,
  at: number | undefined,
): QueryState[] {
  const filters = dropFilters(query, field, at);
  return [
    { ...query, cursor: null, filters },
    {
      ...query,
      cursor: null,
      filters: filters.filter((filter) => !isBoundFilter(def, filter)),
      sort: def.defaultSort,
    },
    defaultQuery(def),
  ];
}

function normalizeFilter(filter: Filter): Filter | null {
  if ("values" in filter) {
    const values = [...new Set(filter.values)];
    return values.length > 0 ? { ...filter, values } : null;
  }
  return filter;
}

function proposeSetFilter(
  def: BaseGridDef,
  query: QueryState,
  given: Filter,
  at: number,
): QueryState[] {
  const filter = normalizeFilter(given);
  if (!filter) {
    return proposeRemove(def, query, given.field, at);
  }
  const field = getField(def, filter.field);
  const target = listFieldFilters(query, filter.field)[at];
  const twin =
    "values" in filter &&
    query.filters.some(
      (item) =>
        item !== target && item.field === filter.field && item.op === filter.op,
    );
  // Two lists with one field and operator would read back from the URL as one list, an OR in place of the AND.
  if (twin) {
    return [];
  }
  if (field && "values" in filter) {
    const literal = isLiteralOp(field, filter.op);
    const fits = literal
      ? canExpandNoneOf(field, filter)
      : filter.values.length <= resolveMaxValues(field);
    if (!fits) {
      return [];
    }
  }
  return [
    { ...query, cursor: null, filters: replaceFilter(query, filter, at) },
  ];
}

function proposeRemoveValue(
  def: BaseGridDef,
  query: QueryState,
  field: string,
  at: number,
  value: string | null,
): QueryState[] {
  const target = listFieldFilters(query, field)[at];
  if (!target || !("values" in target)) {
    return [];
  }
  const values = target.values.filter((item) => item !== value);
  return proposeSetFilter(def, query, { ...target, values }, at);
}

function proposeAddSort(
  query: QueryState,
  field: string,
  direction: SortDirection,
): QueryState[] {
  const top = { ...query, cursor: null };
  const [first, ...then] = query.sort;
  if (field === first.field) {
    return [
      { ...top, sort: [{ field, direction }, ...then] },
      {
        ...top,
        sort: query.sort.map((sort) => ({ field: sort.field, direction })),
      },
    ];
  }
  const known = then.some((sort) => sort.field === field);
  if (!known && query.sort.length >= SORT_MAX) {
    return [];
  }
  const sort = known
    ? query.sort.map((item) =>
        item.field === field ? { field, direction } : item,
      )
    : [...query.sort, { field, direction }];
  return [{ ...top, sort }];
}

function proposeRemoveSort(
  def: BaseGridDef,
  query: QueryState,
  field: string,
): QueryState[] {
  const top = { ...query, cursor: null };
  const fallback = { ...top, sort: def.defaultSort };
  const kept = query.sort.filter((sort) => sort.field !== field);
  return kept.length > 0 ? [{ ...top, sort: kept }, fallback] : [fallback];
}

function proposeGroup(query: QueryState, field: string | null): QueryState[] {
  const top = { ...query, cursor: null };
  if (field === null) {
    return [{ ...top, group: [] }];
  }
  const kept = query.group.slice(1).filter((key) => key !== field);
  return kept.length > 0
    ? [
        { ...top, group: [field, ...kept] },
        { ...top, group: [field] },
      ]
    : [{ ...top, group: [field] }];
}

function proposeSubgroup(
  query: QueryState,
  field: string | null,
): QueryState[] {
  const [lead] = query.group;
  if (lead === undefined || lead === field) {
    return [];
  }
  const group = field === null ? [lead] : [lead, field];
  return [{ ...query, cursor: null, group }];
}

// A change the second level cannot follow keeps the first level alone.
function withSubgroupFallback(
  action: QueryAction,
  candidates: QueryState[],
): QueryState[] {
  if (action.type === "setSubgroup") {
    return candidates;
  }
  return candidates.flatMap((candidate) =>
    candidate.group.length > 1
      ? [candidate, { ...candidate, group: candidate.group.slice(0, 1) }]
      : [candidate],
  );
}

function proposeAction(
  def: BaseGridDef,
  query: QueryState,
  action: QueryAction,
  capabilities: DataSourceCapabilities,
): QueryState[] {
  const top = { ...query, cursor: null };
  switch (action.type) {
    case "setFilter":
      return proposeSetFilter(def, query, action.filter, action.at ?? 0);
    case "removeFilter":
      return proposeRemove(def, query, action.field, action.at);
    case "removeFilterValue":
      return proposeRemoveValue(
        def,
        query,
        action.field,
        action.at,
        action.value,
      );
    case "setCombine":
      return [{ ...top, combine: action.combine }];
    case "setGroup":
      return proposeGroup(query, action.field);
    case "setSubgroup":
      return proposeSubgroup(query, action.field);
    case "setSort": {
      const sort = { field: action.field, direction: action.direction };
      return [
        { ...top, sort: [sort] },
        ...capabilities.sortOrders
          .filter(([first]) => first === action.field)
          .map((fields) => ({
            ...top,
            sort: fields.map((field) => ({
              field,
              direction: action.direction,
            })),
          })),
      ];
    }
    case "addSort":
      return proposeAddSort(query, action.field, action.direction);
    case "removeSort":
      return proposeRemoveSort(def, query, action.field);
    case "resetSort":
      return [{ ...top, sort: def.defaultSort }];
    case "setSearch":
      return [{ ...top, search: action.value }];
    case "clearSearch":
      return [{ ...top, search: null }, defaultQuery(def)];
    case "reset":
      return [defaultQuery(def)];
  }
}

export function applyAction(
  def: BaseGridDef,
  query: QueryState,
  action: QueryAction,
  capabilities: DataSourceCapabilities,
): QueryState {
  const next = withSubgroupFallback(
    action,
    proposeAction(def, query, action, capabilities),
  ).find((candidate) => capabilities.canRun(candidate));
  return next ?? query;
}

function isAvailable(
  def: BaseGridDef,
  query: QueryState,
  action: QueryAction,
  capabilities: DataSourceCapabilities,
): boolean {
  const [first] = proposeAction(def, query, action, capabilities);
  if (first === undefined) {
    return false;
  }
  return withSubgroupFallback(action, [first]).some((candidate) =>
    capabilities.canRun(candidate),
  );
}

interface OpListing {
  field: BaseFieldDef;
  op: FilterOp;
  available: boolean;
}

function listOpListings(
  def: BaseGridDef,
  query: QueryState,
  capabilities: DataSourceCapabilities,
): OpListing[] {
  return def.fields.flatMap((field) =>
    listAllowedOps(capabilities, field.key).map((op) => ({
      field,
      op,
      available: isAvailable(
        def,
        query,
        { type: "setFilter", filter: createProbeFilter(field, op) },
        capabilities,
      ),
    })),
  );
}

function listCoreAvailability(
  def: BaseGridDef,
  query: QueryState,
  capabilities: DataSourceCapabilities,
): Omit<Availability, "filters"> {
  const all = !capabilities.enforcesIndexes;
  return {
    sorts: capabilities.sortFields.filter((field) => {
      const action: QueryAction = { type: "setSort", field, direction: "asc" };
      return withSubgroupFallback(
        action,
        proposeAction(def, query, action, capabilities),
      ).some((candidate) => capabilities.canRun(candidate));
    }),
    thenBy: capabilities.thenByFields.filter(
      (field) =>
        !query.sort.some((sort) => sort.field === field) &&
        isAvailable(
          def,
          query,
          { type: "addSort", field, direction: query.sort[0].direction },
          capabilities,
        ),
    ),
    combineOr:
      capabilities.combineOr &&
      all &&
      isAvailable(
        def,
        query,
        { type: "setCombine", combine: "or" },
        capabilities,
      ),
    groups: capabilities.groupFields.filter((field) =>
      isAvailable(def, query, { type: "setGroup", field }, capabilities),
    ),
    subgroups: capabilities.groupFields.filter(
      (field) =>
        query.group.length > 0 &&
        query.group[0] !== field &&
        isAvailable(def, query, { type: "setSubgroup", field }, capabilities),
    ),
    search:
      capabilities.searchFields.length > 0 &&
      isAvailable(def, query, SEARCH_PROBE, capabilities),
    exactCount: all,
    totals: all,
    facets: all,
  };
}

export function listAvailability(
  def: BaseGridDef,
  query: QueryState,
  capabilities: DataSourceCapabilities,
): Availability {
  const filters = Object.create(null) as Record<string, OpAvailability[]>;
  for (const listing of listOpListings(def, query, capabilities)) {
    const { field, op, available } = listing;
    const entry: OpAvailability = {
      op,
      available,
      reason: available
        ? null
        : explainUnavailable(
            query,
            { type: "filter", field: field.key, op },
            capabilities,
          ),
    };
    filters[field.key] = [...(filters[field.key] ?? []), entry];
  }
  return {
    filters,
    ...listCoreAvailability(def, query, capabilities),
  };
}

const UNINDEXED_CODES: Record<AvailabilityTarget["type"], ReasonCode> = {
  filter: "filter_unindexed",
  sort: "sort_unindexed",
  thenBy: "then_by_unindexed",
  combine: "combine_unindexed",
  search: "search_unindexed",
  group: "group_unindexed",
  subgroup: "group_unindexed",
  exactCount: "count_unindexed",
  totals: "totals_unindexed",
  facets: "facets_unindexed",
};

const EDIT_LOCKED: ReadonlySet<AvailabilityTarget["type"]> = new Set([
  "filter",
  "sort",
  "thenBy",
  "combine",
  "group",
  "subgroup",
  "search",
]);

export function lockAvailability(availability: Availability): Availability {
  const filters = Object.create(null) as Record<string, OpAvailability[]>;
  for (const [field, entries] of Object.entries(availability.filters)) {
    filters[field] = entries.map(({ op }) => ({
      op,
      available: false,
      reason: { code: "edit_mode", field, op },
    }));
  }
  return {
    ...availability,
    filters,
    sorts: [],
    thenBy: [],
    combineOr: false,
    groups: [],
    subgroups: [],
    search: false,
  };
}

// With indexes not enforced nothing waits on an index, so the only reasons left are the sort limit and a query the source answers no other way.
export function explainUnavailable(
  query: QueryState,
  target: AvailabilityTarget,
  capabilities: DataSourceCapabilities,
  editing = false,
): UnavailableReason {
  const field = "field" in target ? target.field : null;
  const op = target.type === "filter" ? target.op : null;
  if (editing && EDIT_LOCKED.has(target.type)) {
    return { code: "edit_mode", field, op };
  }
  const full =
    target.type === "thenBy" &&
    query.sort.length >= SORT_MAX &&
    !query.sort.some((sort) => sort.field === target.field);
  if (full) {
    return { code: "sort_limit", field, op };
  }
  const code = capabilities.enforcesIndexes
    ? UNINDEXED_CODES[target.type]
    : "unavailable";
  return { code, field, op };
}

function stateKey(query: QueryState): string {
  return [
    query.filters
      .map((filter) => {
        const several = "values" in filter && filter.values.length > 1;
        return `${filter.field}:${filter.op}${several ? "*" : ""}`;
      })
      .sort()
      .join("+"),
    query.combine,
    query.group.join(">"),
    query.search !== null ? "search" : "",
    query.sort.map((sort) => sort.field).join(">"),
  ].join("|");
}

export function listControlActions(
  def: BaseGridDef,
  query: QueryState,
  capabilities: DataSourceCapabilities,
): QueryAction[] {
  const actions: QueryAction[] = [{ type: "reset" }];
  for (const listing of listOpListings(def, query, capabilities)) {
    if (listing.available) {
      actions.push({
        type: "setFilter",
        filter: createProbeFilter(listing.field, listing.op),
      });
    }
  }
  for (const filter of query.filters) {
    const at = listFieldFilters(query, filter.field).indexOf(filter);
    actions.push({ type: "removeFilter", field: filter.field, at });
    if ("values" in filter) {
      actions.push({
        type: "removeFilterValue",
        field: filter.field,
        at,
        value: PROBE[1],
      });
    }
  }
  const availability = listCoreAvailability(def, query, capabilities);
  for (const field of availability.sorts) {
    actions.push({ type: "setSort", field, direction: "asc" });
    actions.push({ type: "setSort", field, direction: "desc" });
  }
  for (const field of availability.thenBy) {
    actions.push({ type: "addSort", field, direction: "asc" });
  }
  if (availability.combineOr) {
    actions.push({ type: "setCombine", combine: "or" });
  }
  if (query.combine === "or") {
    actions.push({ type: "setCombine", combine: "and" });
  }
  for (const field of availability.groups) {
    actions.push({ type: "setGroup", field });
  }
  if (query.group.length > 0) {
    actions.push({ type: "setGroup", field: null });
  }
  for (const field of availability.subgroups) {
    actions.push({ type: "setSubgroup", field });
  }
  if (query.group.length > 1) {
    actions.push({ type: "setSubgroup", field: null });
  }
  if (availability.search) {
    actions.push(SEARCH_PROBE);
  }
  if (query.search !== null) {
    actions.push({ type: "clearSearch" });
  }
  return actions;
}

export function enumerateReachableStates(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
): QueryState[] {
  const start = defaultQuery(def);
  const seen = new Map<string, QueryState>([[stateKey(start), start]]);
  const queue = [start];
  while (queue.length > 0) {
    const query = queue.shift() as QueryState;
    for (const action of listControlActions(def, query, capabilities)) {
      const next = applyAction(def, query, action, capabilities);
      const key = stateKey(next);
      if (!seen.has(key)) {
        seen.set(key, next);
        queue.push(next);
      }
    }
  }
  return [...seen.values()];
}
