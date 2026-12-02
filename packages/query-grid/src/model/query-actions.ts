import {
  getField,
  isSameSort,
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
import { listCapableOps, type AvailabilityContext } from "./capabilities.ts";
import { canExpandNoneOf } from "./filter-values.ts";
import { TEXT_INDEX_MIN_LENGTH } from "./indexes.ts";
import {
  getOperatorShape,
  isLiteralOp,
  OPERATORS,
  listFixedValues,
  resolveFieldKind,
  TEXT_MATCH_OPS,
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
  | "search_alone"
  | "search_unordered"
  | "search_no_combine"
  | "no_sort_index"
  | "range_needs_sort"
  | "no_sort_with"
  | "no_filter_with"
  | "no_range_with"
  | "narrow_first"
  | "narrow_counting"
  | "no_group_with"
  | "subgroup_unaggregated"
  | "subgroup_filtered"
  | "no_combine_or"
  | "sort_limit";

export interface UnavailableReason {
  code: ReasonCode;
  field: string | null;
  filters: string[];
  ranges: string[];
  sort: string;
  rows: number | null;
  capped: boolean;
  narrowBy: string[];
}

export interface OpAvailability {
  op: FilterOp;
  available: boolean;
  reason: UnavailableReason | null;
  minLength?: number;
}

export interface Availability {
  filters: Record<string, OpAvailability[]>;
  sorts: string[];
  thenBy: string[];
  combineOr: boolean;
  groups: string[];
  subgroups: string[];
  search: boolean;
}

export type AvailabilityTarget =
  | { kind: "filter"; field: string; op: FilterOp }
  | { kind: "sort"; field: string }
  | { kind: "thenBy"; field: string }
  | { kind: "combine" }
  | { kind: "group"; field: string }
  | { kind: "subgroup"; field: string }
  | { kind: "search" };

const PROBE = ["x", "y"];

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

// A probe stands for any value the control could send: a text one long enough for a text index, a list one the fixed values keep a remainder of.
export function createProbeFilter(
  field: BaseFieldDef,
  op: FilterOp,
  short = false,
): Filter {
  const { key } = field;
  switch (getOperatorShape(op)) {
    case "one": {
      const text = resolveFieldKind(field) === "text" && !short;
      return {
        field: key,
        op,
        value: text ? "x".repeat(TEXT_INDEX_MIN_LENGTH) : "x",
      } as Filter;
    }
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
  const kind = field ? resolveFieldKind(field) : null;
  return (
    (kind === "number" || kind === "date") &&
    getOperatorShape(filter.op) !== "none"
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
  const top = { ...query, cursor: null };
  const replaced = { ...top, filters: replaceFilter(query, filter, at) };
  if (!isBoundFilter(def, filter)) {
    return [replaced];
  }
  return [
    replaced,
    {
      ...top,
      filters: [
        ...query.filters.filter(
          (item) => item.field !== filter.field && !isBoundFilter(def, item),
        ),
        filter,
      ],
    },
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

// A change the second level cannot follow keeps the first level alone, so the second level never holds a filter or a sort.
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
  context: AvailabilityContext,
): QueryState[] {
  const top = { ...query, cursor: null };
  const searchIsOrdered = context.capabilities.searchIsOrdered;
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
      const unordered =
        !searchIsOrdered &&
        query.search !== null &&
        !context.allSearchMatchesLoaded;
      const sort = { field: action.field, direction: action.direction };
      if (unordered) {
        return isSameSort([sort], def.defaultSort.slice(0, 1))
          ? [{ ...top, sort: def.defaultSort }]
          : [];
      }
      return [
        { ...top, sort: [sort] },
        ...context.capabilities.sortOrders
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
    case "addSort": {
      const unordered =
        !searchIsOrdered &&
        query.search !== null &&
        !context.allSearchMatchesLoaded;
      return unordered
        ? []
        : proposeAddSort(query, action.field, action.direction);
    }
    case "removeSort":
      return proposeRemoveSort(def, query, action.field);
    case "resetSort":
      return [{ ...top, sort: def.defaultSort }];
    case "setSearch":
      if (searchIsOrdered) {
        return [{ ...top, search: action.value }];
      }
      return [
        {
          ...top,
          search: action.value,
          sort: def.defaultSort,
        },
      ];
    case "clearSearch":
      return [{ ...top, search: null }, defaultQuery(def)];
    case "reset":
      return [defaultQuery(def)];
  }
}

type NarrowFit = "fits" | "over" | "unknown";

function fitNarrowLimit(
  candidate: QueryState,
  context: AvailabilityContext,
): NarrowFit {
  const { capabilities, narrowed } = context;
  if (!capabilities.narrowLimited || !capabilities.isNarrowed(candidate)) {
    return "fits";
  }
  const basis = capabilities.narrowBasis(candidate);
  if (narrowed && basis === narrowed.andBasis) {
    return narrowed.and.over ? "over" : "fits";
  }
  if (narrowed?.or && basis === narrowed.orBasis) {
    return narrowed.or.over ? "over" : "fits";
  }
  return "unknown";
}

// A set whose size is not known yet may only be entered from a query already running over a narrowed set, where the server has the last word.
function isAnswerable(
  query: QueryState,
  candidate: QueryState,
  context: AvailabilityContext,
): boolean {
  if (!context.capabilities.canRun(candidate)) {
    return false;
  }
  const fit = fitNarrowLimit(candidate, context);
  return (
    fit === "fits" ||
    (fit === "unknown" && context.capabilities.isNarrowed(query))
  );
}

export function applyAction(
  def: BaseGridDef,
  query: QueryState,
  action: QueryAction,
  context: AvailabilityContext,
): QueryState {
  const next = withSubgroupFallback(
    action,
    proposeAction(def, query, action, context),
  ).find((candidate) => isAnswerable(query, candidate, context));
  return next ?? query;
}

function isAvailable(
  def: BaseGridDef,
  query: QueryState,
  action: QueryAction,
  context: AvailabilityContext,
): boolean {
  const [first] = proposeAction(def, query, action, context);
  if (first === undefined) {
    return false;
  }
  return withSubgroupFallback(action, [first]).some((candidate) =>
    isAnswerable(query, candidate, context),
  );
}

function isOpAvailable(
  def: BaseGridDef,
  query: QueryState,
  field: BaseFieldDef,
  op: FilterOp,
  context: AvailabilityContext,
  short = false,
): boolean {
  const filter = createProbeFilter(field, op, short);
  return isAvailable(def, query, { type: "setFilter", filter }, context);
}

interface OpListing {
  field: BaseFieldDef;
  op: FilterOp;
  available: boolean;
}

function listOpListings(
  def: BaseGridDef,
  query: QueryState,
  context: AvailabilityContext,
): OpListing[] {
  return def.fields.flatMap((field) =>
    listCapableOps(context.capabilities, field.key).map((op) => ({
      field,
      op,
      available: isOpAvailable(def, query, field, op, context),
    })),
  );
}

function resolveMinLength(
  def: BaseGridDef,
  query: QueryState,
  listing: OpListing,
  context: AvailabilityContext,
): number | undefined {
  const { field, op, available } = listing;
  const matched = available && TEXT_MATCH_OPS.includes(op);
  if (!matched || isOpAvailable(def, query, field, op, context, true)) {
    return undefined;
  }
  return TEXT_INDEX_MIN_LENGTH;
}

function listCoreAvailability(
  def: BaseGridDef,
  query: QueryState,
  context: AvailabilityContext,
): Omit<Availability, "filters"> {
  return {
    sorts: context.capabilities.sortFields.filter((field) => {
      const action: QueryAction = { type: "setSort", field, direction: "asc" };
      return withSubgroupFallback(
        action,
        proposeAction(def, query, action, context),
      ).some((candidate) => isAnswerable(query, candidate, context));
    }),
    thenBy: context.capabilities.thenByFields.filter(
      (field) =>
        !query.sort.some((sort) => sort.field === field) &&
        isAvailable(
          def,
          query,
          { type: "addSort", field, direction: query.sort[0].direction },
          context,
        ),
    ),
    combineOr:
      context.capabilities.combineOr &&
      isAvailable(def, query, { type: "setCombine", combine: "or" }, context),
    groups: context.capabilities.groupFields.filter((field) =>
      isAvailable(def, query, { type: "setGroup", field }, context),
    ),
    subgroups: context.capabilities.subgroupFields.filter(
      (field) =>
        query.group.length > 0 &&
        query.group[0] !== field &&
        isAvailable(def, query, { type: "setSubgroup", field }, context),
    ),
    search: isAvailable(
      def,
      query,
      { type: "setSearch", value: "xxx" },
      context,
    ),
  };
}

export function listAvailability(
  def: BaseGridDef,
  query: QueryState,
  context: AvailabilityContext,
): Availability {
  const filters = Object.create(null) as Record<string, OpAvailability[]>;
  for (const listing of listOpListings(def, query, context)) {
    const { field, op, available } = listing;
    const minLength = resolveMinLength(def, query, listing, context);
    const entry: OpAvailability = {
      op,
      available,
      reason: available
        ? null
        : explainUnavailable(
            def,
            query,
            { kind: "filter", field: field.key, op },
            context,
          ),
      ...(minLength === undefined ? {} : { minLength }),
    };
    filters[field.key] = [...(filters[field.key] ?? []), entry];
  }
  return {
    filters,
    ...listCoreAvailability(def, query, context),
  };
}

function isRangeOp(op: FilterOp): boolean {
  return OPERATORS[op].kinds.every(
    (kind) => kind === "number" || kind === "date",
  );
}

function describeQuery(
  query: QueryState,
  code: ReasonCode,
  field: string | null,
): UnavailableReason {
  const others = query.filters.filter((filter) => filter.field !== field);
  return {
    code,
    field,
    filters: [
      ...new Set(
        others
          .filter((filter) => !isRangeOp(filter.op))
          .map((filter) => filter.field),
      ),
    ],
    ranges: [
      ...new Set(
        others
          .filter((filter) => isRangeOp(filter.op))
          .map((filter) => filter.field),
      ),
    ],
    sort: query.sort[0].field,
    rows: null,
    capped: false,
    narrowBy: [],
  };
}

const NARROW_BY_MAX = 2;

function toCandidate(
  def: BaseGridDef,
  query: QueryState,
  target: AvailabilityTarget,
): QueryState {
  switch (target.kind) {
    case "filter": {
      const field = getField(def, target.field);
      if (!field) {
        return query;
      }
      const filter = createProbeFilter(field, target.op);
      return { ...query, filters: replaceFilter(query, filter, 0) };
    }
    case "combine":
      return { ...query, combine: "or" };
    case "group":
      return { ...query, group: [target.field] };
    case "subgroup":
      return query.group.length === 0
        ? query
        : { ...query, group: [query.group[0], target.field] };
    case "thenBy": {
      const [first, ...then] = query.sort;
      return {
        ...query,
        sort: [
          first,
          ...then.filter((sort) => sort.field !== target.field),
          { field: target.field, direction: first.direction },
        ],
      };
    }
    default:
      return query;
  }
}

function listNarrowBy(
  def: BaseGridDef,
  query: QueryState,
  context: AvailabilityContext,
): string[] {
  return def.fields
    .filter(
      (field) =>
        resolveFieldKind(field) === "choice" &&
        listCapableOps(context.capabilities, field.key).includes("any_of") &&
        listFieldFilters(query, field.key).length === 0,
    )
    .map((field) => field.key)
    .slice(0, NARROW_BY_MAX);
}

function explainNarrowing(
  def: BaseGridDef,
  query: QueryState,
  target: AvailabilityTarget,
  context: AvailabilityContext,
): UnavailableReason | null {
  const { capabilities, narrowed } = context;
  const candidate = toCandidate(def, query, target);
  if (candidate === query || !capabilities.canRun(candidate)) {
    return null;
  }
  const field = "field" in target ? target.field : null;
  const fit = fitNarrowLimit(candidate, context);
  if (fit === "fits") {
    return null;
  }
  if (fit === "unknown" || !narrowed) {
    return describeQuery(query, "narrow_counting", field);
  }
  const size = target.kind === "combine" ? narrowed.or : narrowed.and;
  return {
    ...describeQuery(query, "narrow_first", field),
    rows: size?.rows ?? narrowed.limit,
    capped: size?.capped ?? true,
    narrowBy:
      target.kind === "combine" ? [] : listNarrowBy(def, query, context),
  };
}

function explainFilter(
  def: BaseGridDef,
  query: QueryState,
  target: Extract<AvailabilityTarget, { kind: "filter" }>,
): UnavailableReason {
  const field = getField(def, target.field);
  const compared =
    isRangeOp(target.op) ||
    (target.op === "equals" &&
      field !== null &&
      resolveFieldKind(field) !== "text");
  if (!compared) {
    return describeQuery(query, "no_filter_with", target.field);
  }
  return describeQuery(
    query,
    query.sort[0].field === target.field ? "no_range_with" : "range_needs_sort",
    target.field,
  );
}

function explainSubgroup(
  query: QueryState,
  field: string,
  context: AvailabilityContext,
): UnavailableReason {
  const { capabilities } = context;
  const [lead] = query.group;
  if (lead === undefined || !capabilities.subgroupFields.includes(lead)) {
    return describeQuery(query, "subgroup_unaggregated", lead ?? field);
  }
  const ungrouped = { ...query, group: [] };
  if (!capabilities.isFacetCountExact(ungrouped, lead)) {
    return describeQuery(query, "subgroup_filtered", field);
  }
  return describeQuery(query, "no_group_with", field);
}

export function explainUnavailable(
  def: BaseGridDef,
  query: QueryState,
  target: AvailabilityTarget,
  context: AvailabilityContext,
): UnavailableReason {
  if (target.kind === "search") {
    return describeQuery(query, "search_alone", null);
  }
  if (query.search !== null && target.kind === "combine") {
    return describeQuery(query, "search_no_combine", null);
  }
  const narrowing =
    query.search === null
      ? explainNarrowing(def, query, target, context)
      : null;
  if (narrowing) {
    return narrowing;
  }
  if (target.kind === "combine") {
    return describeQuery(query, "no_combine_or", null);
  }
  if (target.kind === "subgroup") {
    return explainSubgroup(query, target.field, context);
  }
  if (target.kind === "group") {
    return describeQuery(
      query,
      query.search === null ? "no_group_with" : "search_no_combine",
      target.field,
    );
  }
  const sorting = target.kind === "sort" || target.kind === "thenBy";
  if (query.search !== null && sorting) {
    return describeQuery(
      query,
      context.allSearchMatchesLoaded ? "no_sort_index" : "search_unordered",
      target.field,
    );
  }
  if (query.search !== null) {
    return describeQuery(query, "search_no_combine", target.field);
  }
  if (target.kind === "thenBy" && query.sort.length >= SORT_MAX) {
    return describeQuery(query, "sort_limit", target.field);
  }
  if (sorting) {
    return {
      ...describeQuery(query, "no_sort_with", null),
      field: target.field,
    };
  }
  return explainFilter(def, query, target);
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
  context: AvailabilityContext,
): QueryAction[] {
  const actions: QueryAction[] = [{ type: "reset" }];
  for (const { field, op, available } of listOpListings(def, query, context)) {
    if (available) {
      actions.push({ type: "setFilter", filter: createProbeFilter(field, op) });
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
  const availability = listCoreAvailability(def, query, context);
  for (const field of availability.sorts) {
    actions.push({ type: "setSort", field, direction: "asc" });
    actions.push({ type: "setSort", field, direction: "desc" });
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
    actions.push({ type: "setSearch", value: "xxx" });
  }
  if (query.search !== null) {
    actions.push({ type: "clearSearch" });
  }
  return actions;
}

export function enumerateReachableStates(
  def: BaseGridDef,
  context: AvailabilityContext,
): QueryState[] {
  const start = defaultQuery(def);
  const seen = new Map<string, QueryState>([[stateKey(start), start]]);
  const queue = [start];
  while (queue.length > 0) {
    const query = queue.shift() as QueryState;
    for (const action of listControlActions(def, query, context)) {
      const next = applyAction(def, query, action, context);
      const key = stateKey(next);
      if (!seen.has(key)) {
        seen.set(key, next);
        queue.push(next);
      }
    }
  }
  return [...seen.values()];
}
