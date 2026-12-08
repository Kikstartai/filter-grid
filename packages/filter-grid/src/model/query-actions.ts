import {
  getField,
  resolveMaxValues,
  type BaseFieldDef,
  type BaseGridDef,
  type FieldType,
  type SortDirection,
  type Sort,
} from "./grid-def.ts";
import {
  GROUP_MAX,
  hasFilters,
  listFieldFilters,
  SORT_MAX,
  type Combinator,
  type Filter,
  type QueryState,
} from "./query-state.ts";
import { listAllowedOps, type DataSourceCapabilities } from "./capabilities.ts";
import {
  getFilterValueType,
  listFixedValues,
  resolveFilterType,
  type FilterOp,
} from "./operators.ts";
import { toLiteralQuery } from "./literal-filters.ts";
import { getGridFilter, withRequiredFilters } from "./grid-filters.ts";
import { sameJson } from "./load.ts";
import type { Problem } from "./problems.ts";
import {
  SEARCH_MIN_LENGTH,
  validateFilterCount,
  validateQueryValues,
} from "./query-validate.ts";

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
  | { type: "setSubgroup"; field: string | null; level: number }
  | { type: "setSort"; field: string; direction: SortDirection }
  | { type: "addSort"; field: string; direction: SortDirection }
  | { type: "removeSort"; field: string }
  | { type: "resetSort" }
  | { type: "setSearch"; value: string }
  | { type: "clearSearch" }
  | { type: "clearFilters" }
  | { type: "reset" }
  | { type: "batch"; actions: QueryAction[] };

export type ReasonCode = "sort_limit" | "edit_mode" | "unavailable";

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
  subgroups: string[][];
  search: boolean;
}

export type AvailabilityTarget =
  | { type: "filter"; field: string; op: FilterOp }
  | { type: "sort"; field: string }
  | { type: "thenBy"; field: string }
  | { type: "combine" }
  | { type: "group"; field: string }
  | { type: "subgroup"; field: string; level: number }
  | { type: "search" };

const PROBE_VALUES: Record<FieldType, [string, string]> = {
  id: [
    "00000000-0000-4000-8000-000000000001",
    "00000000-0000-4000-8000-000000000002",
  ],
  text: ["x", "y"],
  enum: ["x", "y"],
  integer: ["1", "2"],
  decimal: ["1", "2"],
  money: ["1", "2"],
  boolean: ["true", "false"],
  date: ["2026-01-01", "2026-01-02"],
  datetime: ["2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z"],
  array: ["x", "y"],
};
const SEARCH_PROBE: QueryAction = {
  type: "setSearch",
  value: "x".repeat(SEARCH_MIN_LENGTH),
};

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

function listProbeValues(def: BaseGridDef, key: string): [string, string] {
  const field = getField(def, key);
  return field ? PROBE_VALUES[field.type] : PROBE_VALUES.text;
}

// A probe stands for any valid value the control could send: a list one the fixed values keep a remainder of.
export function createProbeFilter(
  field: BaseFieldDef,
  op: FilterOp,
  period = "today",
): Filter {
  const { key } = field;
  const [low, high] = PROBE_VALUES[field.type];
  switch (getFilterValueType(op)) {
    case "value":
      return { field: key, op, value: low } as Filter;
    case "between":
      return { field: key, op, min: low, max: high } as Filter;
    case "list": {
      const [first] = listFixedValues(field) ?? [low];
      return { field: key, op, values: [first] } as Filter;
    }
    case "period":
      return { field: key, op: "in_period", period };
    case "blank":
      return { field: key, op } as Filter;
  }
}

function isBoundFilter(def: BaseGridDef, filter: Filter): boolean {
  const field = getField(def, filter.field);
  const filterType = field ? resolveFilterType(field) : null;
  return (
    (filterType === "number" || filterType === "date") &&
    getFilterValueType(filter.op) !== "blank"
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
  if (
    field &&
    "values" in filter &&
    filter.values.length > resolveMaxValues(field)
  ) {
    return [];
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
  return [{ ...top, group: [field, ...kept] }];
}

function isGroupLevelOpen(group: string[], level: number): boolean {
  return level >= 1 && level < GROUP_MAX && group.length >= level;
}

// A level below the first exists only under a set parent, up to GROUP_MAX, and offers the group fields not used above it.
export function listGroupLevelFields(
  groupFields: string[],
  group: string[],
  level: number,
): string[] {
  if (!isGroupLevelOpen(group, level)) {
    return [];
  }
  const above = group.slice(0, level);
  return groupFields.filter((key) => !above.includes(key));
}

// A level below the first sets the field at that level and keeps the deeper ones it does not repeat; None drops it and every level under it.
function proposeSubgroup(
  query: QueryState,
  field: string | null,
  level: number,
): QueryState[] {
  const above = query.group.slice(0, level);
  if (
    !isGroupLevelOpen(query.group, level) ||
    (field && above.includes(field))
  ) {
    return [];
  }
  if (field === null) {
    return [{ ...query, cursor: null, group: above }];
  }
  const below = query.group.slice(level + 1).filter((key) => key !== field);
  return [{ ...query, cursor: null, group: [...above, field, ...below] }];
}

function proposeAction(
  def: BaseGridDef,
  query: QueryState,
  action: QueryAction,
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
      return proposeSubgroup(query, action.field, action.level);
    case "setSort": {
      const sort = { field: action.field, direction: action.direction };
      return [{ ...top, sort: [sort] }];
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
    case "clearFilters":
      return [
        { ...top, filters: [], combine: "and" },
        { ...top, filters: [], combine: "and", sort: def.defaultSort },
        defaultQuery(def),
      ];
    case "reset":
      return [defaultQuery(def)];
    case "batch":
      return [];
  }
}

const clearable = new WeakMap<
  DataSourceCapabilities,
  WeakMap<QueryState, boolean>
>();

export function hasClearableFilters(
  def: BaseGridDef,
  query: QueryState,
  capabilities: DataSourceCapabilities,
): boolean {
  const known = clearable.get(capabilities) ?? new WeakMap();
  clearable.set(capabilities, known);
  const held = known.get(query);
  if (held !== undefined) {
    return held;
  }
  const cleared = withRequiredFilters(
    def,
    applyAction(def, query, { type: "clearFilters" }, capabilities),
    capabilities,
  );
  const answer = !sameJson(cleared, query);
  known.set(query, answer);
  return answer;
}

// A change to several parts of the query is one action, so the store emits once: one URL write, one load.
export function applyAction(
  def: BaseGridDef,
  query: QueryState,
  action: QueryAction,
  capabilities: DataSourceCapabilities,
): QueryState {
  if (action.type === "batch") {
    return action.actions.reduce(
      (current, step) => applyAction(def, current, step, capabilities),
      query,
    );
  }
  const next = proposeAction(def, query, action).find(
    (candidate) => validateUserQuery(def, capabilities, candidate) === null,
  );
  return next ?? query;
}

// One rule for what the store holds, on an action, a control's availability and a URL read alike, so nothing lands that a reload or Back would wipe.
export function validateUserQuery(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  query: QueryState,
): Problem | null {
  if (!capabilities.allows(query)) {
    return { code: "invalid_query", params: {} };
  }
  return (
    validateFilterCount(query) ??
    validateQueryValues(def, toLiteralQuery(def, query, null))
  );
}

function isAvailable(
  def: BaseGridDef,
  query: QueryState,
  action: QueryAction,
  capabilities: DataSourceCapabilities,
): boolean {
  const [first] = proposeAction(def, query, action);
  return (
    first !== undefined && validateUserQuery(def, capabilities, first) === null
  );
}

interface OpListing {
  field: BaseFieldDef;
  op: FilterOp;
  available: boolean;
}

function resolveProbePeriod(
  def: BaseGridDef,
  field: BaseFieldDef,
): string | undefined {
  return getGridFilter(def, field.key)?.periods[0]?.key;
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
        {
          type: "setFilter",
          filter: createProbeFilter(field, op, resolveProbePeriod(def, field)),
        },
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
  return {
    sorts: capabilities.sortFields.filter((field) =>
      isAvailable(
        def,
        query,
        { type: "setSort", field, direction: "asc" },
        capabilities,
      ),
    ),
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
      isAvailable(
        def,
        query,
        { type: "setCombine", combine: "or" },
        capabilities,
      ),
    groups: capabilities.groupFields.filter((field) =>
      isAvailable(def, query, { type: "setGroup", field }, capabilities),
    ),
    subgroups: query.group
      .slice(0, GROUP_MAX - 1)
      .map((_, at) =>
        listGroupLevelFields(
          capabilities.groupFields,
          query.group,
          at + 1,
        ).filter((field) =>
          isAvailable(
            def,
            query,
            { type: "setSubgroup", field, level: at + 1 },
            capabilities,
          ),
        ),
      ),
    search:
      capabilities.searchFields.length > 0 &&
      isAvailable(def, query, SEARCH_PROBE, capabilities),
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
        : explainUnavailable(query, { type: "filter", field: field.key, op }),
    };
    filters[field.key] = [...(filters[field.key] ?? []), entry];
  }
  return {
    filters,
    ...listCoreAvailability(def, query, capabilities),
  };
}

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

export function isTargetAvailable(
  availability: Availability,
  target: AvailabilityTarget,
): boolean {
  switch (target.type) {
    case "search":
      return availability.search;
    case "combine":
      return availability.combineOr;
    case "filter":
      return (availability.filters[target.field] ?? []).some(
        (entry) => entry.op === target.op && entry.available,
      );
    case "group":
      return availability.groups.includes(target.field);
    case "subgroup":
      return (availability.subgroups[target.level - 1] ?? []).includes(
        target.field,
      );
    case "sort":
      return availability.sorts.includes(target.field);
    case "thenBy":
      return availability.thenBy.includes(target.field);
  }
}

export function flipDirection(direction: SortDirection | null): SortDirection {
  return direction === "desc" ? "asc" : "desc";
}

// A further sort column cycles: added the way the first runs, then turned, then removed.
export function planSortPress(sorts: Sort[], field: string): QueryAction {
  const [first, ...thenBy] = sorts;
  const known = thenBy.find((sort) => sort.field === field);
  if (known && first && known.direction !== first.direction) {
    return { type: "removeSort", field };
  }
  const direction = sorts.find((sort) => sort.field === field)?.direction;
  return {
    type: "addSort",
    field,
    direction: direction
      ? flipDirection(direction)
      : (first?.direction ?? "asc"),
  };
}

export function planHeaderSortPress(
  def: BaseGridDef,
  sorts: Sort[],
  field: string,
): QueryAction {
  const [lead, ...thenBy] = sorts;
  const current = lead?.field === field ? lead.direction : null;
  const [home] = def.defaultSort;
  const keep = (direction: SortDirection): QueryAction =>
    thenBy.length > 0 && current !== null
      ? { type: "addSort", field, direction }
      : { type: "setSort", field, direction };
  if (home?.field === field) {
    return keep(current ? flipDirection(current) : home.direction);
  }
  if (current === null) {
    return { type: "setSort", field, direction: "asc" };
  }
  if (current === "asc") {
    return keep("desc");
  }
  return { type: "resetSort" };
}

// The browser knows only two reasons for certain, the sort limit and Edit mode; anything else the def cannot express is plainly unavailable.
export function explainUnavailable(
  query: QueryState,
  target: AvailabilityTarget,
  editing = false,
): UnavailableReason {
  const field = "field" in target ? target.field : null;
  const op = target.type === "filter" ? target.op : null;
  if (editing) {
    return { code: "edit_mode", field, op };
  }
  const full =
    target.type === "thenBy" &&
    query.sort.length >= SORT_MAX &&
    !query.sort.some((sort) => sort.field === target.field);
  if (full) {
    return { code: "sort_limit", field, op };
  }
  return { code: "unavailable", field, op };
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
  if (hasFilters(query)) {
    actions.push({ type: "clearFilters" });
  }
  for (const listing of listOpListings(def, query, capabilities)) {
    if (listing.available) {
      actions.push({
        type: "setFilter",
        filter: createProbeFilter(
          listing.field,
          listing.op,
          resolveProbePeriod(def, listing.field),
        ),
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
        value: listProbeValues(def, filter.field)[1],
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
  availability.subgroups.forEach((fields, at) => {
    for (const field of fields) {
      actions.push({ type: "setSubgroup", field, level: at + 1 });
    }
    if (query.group.length > at + 1) {
      actions.push({ type: "setSubgroup", field: null, level: at + 1 });
    }
  });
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
