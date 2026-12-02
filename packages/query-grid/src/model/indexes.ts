import {
  getReorderField,
  getSortField,
  isIndexEnforced,
  resolveKeyField,
  listArrayIndexed,
  listGridIndexes,
  listReadFields,
  listSearchFields,
  listSortIndexes,
  listTextIndexed,
  type BaseFieldDef,
  type BaseGridDef,
  type IndexDef,
  type IndexedGridDef,
  type SortState,
} from "./grid-def.ts";
import {
  isLiteralOp,
  listFieldOps,
  listIndexTypes,
  resolveFilterType,
  type FilterOp,
} from "./operators.ts";
import { GROUP_MAX, SORT_MAX, type QueryState } from "./query-state.ts";
import type { DataSourceCapabilities } from "./capabilities.ts";
import type { Problem } from "./problems.ts";

// What the lookup reads: the indexed fields, which of them each index type answers (negated for an operator no index answers), the orders a then-by may follow (null for any), and whether Match any, the search, grouping and the summaries run.
interface IndexLookup {
  fields: string[];
  filtered: string[];
  led: string[];
  texts: string[];
  arrays: string[];
  negated: string[];
  orders: string[][] | null;
  combine: boolean;
  search: boolean;
  group: boolean;
  summaries: boolean;
  holdsAllRows: boolean;
}

export type SummaryType = "count" | "totals" | "facets";

export function indexId(index: IndexDef): string {
  if ("text" in index) {
    return `text:${index.text}`;
  }
  if ("array" in index) {
    return `array:${index.array}`;
  }
  return `${[...index.filter].sort().join("+")}|${index.sort.join(">")}`;
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

export function listIndexedFields(indexes: IndexDef[]): string[] {
  return unique([
    ...listSortIndexes(indexes).flatMap((index) => [
      ...index.filter,
      ...index.sort,
    ]),
    ...listTextIndexed(indexes),
    ...listArrayIndexed(indexes),
  ]);
}

function readDeclaredLookup(indexes: IndexDef[]): IndexLookup {
  const sorts = listSortIndexes(indexes);
  return {
    fields: listIndexedFields(indexes),
    filtered: unique(sorts.flatMap((index) => index.filter)),
    led: unique(sorts.map((index) => index.sort[0])),
    texts: listTextIndexed(indexes),
    arrays: listArrayIndexed(indexes),
    negated: [],
    orders: sorts.map((index) => index.sort),
    combine: false,
    search: false,
    group: false,
    summaries: false,
    holdsAllRows: false,
  };
}

function indexEverything(fields: string[], holdsAllRows: boolean): IndexLookup {
  return {
    fields,
    filtered: fields,
    led: fields,
    texts: fields,
    arrays: fields,
    negated: fields,
    orders: null,
    combine: true,
    search: true,
    group: true,
    summaries: true,
    holdsAllRows,
  };
}

const lookups = new WeakMap<IndexedGridDef, IndexLookup>();
const heldLookups = new WeakMap<IndexedGridDef, IndexLookup>();
const alloweds = new WeakMap<IndexLookup, Allowed>();

function buildIndexLookup(
  def: IndexedGridDef,
  holdsAllRows: boolean,
): IndexLookup {
  if (holdsAllRows) {
    return indexEverything(
      listReadFields(def).map((field) => field.key),
      true,
    );
  }
  const declared = readDeclaredLookup(listGridIndexes(def));
  return isIndexEnforced(def)
    ? declared
    : indexEverything(declared.fields, false);
}

// Enforced, the declared indexes are the input as they stand; not enforced, every field an index declares takes every index type; a client grid holds its rows, so every field does.
function readIndexLookup(
  def: IndexedGridDef,
  holdsAllRows = false,
): IndexLookup {
  const cache = holdsAllRows ? heldLookups : lookups;
  const lookup = cache.get(def) ?? buildIndexLookup(def, holdsAllRows);
  cache.set(def, lookup);
  return lookup;
}

// Each operator names the index types that answer it, so whether a field takes an operator is a lookup in its indexes, never a guess at cost.
function isOpAnswered(lookup: IndexLookup, key: string, op: FilterOp): boolean {
  const indexTypes = listIndexTypes(op);
  if (indexTypes.length === 0) {
    return lookup.negated.includes(key);
  }
  return indexTypes.some((indexType) => {
    switch (indexType) {
      case "filter":
        return lookup.filtered.includes(key);
      case "sort":
        return lookup.led.includes(key);
      case "text":
        return lookup.texts.includes(key);
      case "array":
        return lookup.arrays.includes(key);
    }
  });
}

export function isOpIndexed(
  def: IndexedGridDef,
  key: string,
  op: FilterOp,
): boolean {
  return isOpAnswered(readIndexLookup(def), key, op);
}

// A keyset needs a value in every row, so a nullable column and a list never sort a server grid; a source holding every row sorts any column.
function isSortable(field: BaseFieldDef, holdsAllRows: boolean): boolean {
  return holdsAllRows || (!field.nullable && !isOverlapField(field));
}

function listSortFields(def: BaseGridDef, lookup: IndexLookup): string[] {
  return listReadFields(def)
    .filter(
      (field) =>
        lookup.fields.includes(field.key) &&
        getSortField(def, field.key) !== null &&
        isSortable(field, lookup.holdsAllRows),
    )
    .map((field) => field.key);
}

// Manual order is never one column of several, and the key already ends every order on a server grid.
function listIndexedThenBy(def: BaseGridDef, lookup: IndexLookup): string[] {
  const key = resolveKeyField(def);
  const reorder = getReorderField(def)?.key;
  return listSortFields(def, lookup).filter(
    (field) => field !== reorder && (lookup.holdsAllRows || field !== key),
  );
}

function hasValidSort(query: QueryState, allowed: string[]): boolean {
  const keys = query.sort.map((sort) => sort.field);
  return (
    keys.length > 0 &&
    keys.length <= SORT_MAX &&
    new Set(keys).size === keys.length &&
    keys.slice(1).every((key) => allowed.includes(key))
  );
}

// One btree read forward or backward gives every column the same direction, so a then-by follows a declared order, all one way, unless every order is answered.
function isSortAnswered(lookup: IndexLookup, sort: SortState[]): boolean {
  const [lead] = sort;
  if (sort.length === 1 || lookup.orders === null) {
    return lookup.led.includes(lead.field);
  }
  return lookup.orders.some(
    (order) =>
      sort.length <= order.length &&
      sort.every(
        (item, at) =>
          item.field === order[at] && item.direction === lead.direction,
      ),
  );
}

// A row holds many values of a list, so it would sit in no one group.
export function isGroupField(field: BaseFieldDef): boolean {
  if (isOverlapField(field)) {
    return false;
  }
  const filterType = resolveFilterType(field);
  return (
    (filterType === "choice" || filterType === "text") &&
    (field.type !== "id" || field.lookup !== undefined)
  );
}

export function isTextField(field: BaseFieldDef): boolean {
  return resolveFilterType(field) === "text";
}

export function isOverlapField(field: BaseFieldDef): boolean {
  return field.type === "array";
}

export function isCombineOr(query: QueryState): boolean {
  return query.combine === "or" && query.filters.length > 1;
}

function listIndexedFieldDefs(
  def: BaseGridDef,
  lookup: IndexLookup,
): BaseFieldDef[] {
  return def.fields.filter((field) => lookup.fields.includes(field.key));
}

function listIndexedFilterOps(
  def: BaseGridDef,
  lookup: IndexLookup,
): Record<string, FilterOp[]> {
  return Object.fromEntries(
    listIndexedFieldDefs(def, lookup)
      .map(
        (field) =>
          [
            field.key,
            listFieldOps(field).filter((op) => !isLiteralOp(field, op)),
          ] as const,
      )
      .filter(([, ops]) => ops.length > 0),
  );
}

function hasFilterOps(
  filterOps: Record<string, FilterOp[]>,
  query: QueryState,
): boolean {
  return query.filters.every(
    (filter) =>
      Object.hasOwn(filterOps, filter.field) &&
      filterOps[filter.field].includes(filter.op),
  );
}

function isGroupShape(group: string[]): boolean {
  return (
    group.length <= GROUP_MAX &&
    group.every((key, at) => group.indexOf(key) === at)
  );
}

interface Allowed {
  filterOps: Record<string, FilterOp[]>;
  groupFields: string[];
  sortFields: string[];
  thenByFields: string[];
  searchFields: string[];
}

function buildAllowed(def: BaseGridDef, lookup: IndexLookup): Allowed {
  return {
    filterOps: listIndexedFilterOps(def, lookup),
    groupFields: listIndexedFieldDefs(def, lookup)
      .filter(isGroupField)
      .map((field) => field.key),
    sortFields: listSortFields(def, lookup),
    thenByFields: listIndexedThenBy(def, lookup),
    searchFields: listSearchFields(def),
  };
}

function listAllowed(def: BaseGridDef, lookup: IndexLookup): Allowed {
  const allowed = alloweds.get(lookup) ?? buildAllowed(def, lookup);
  alloweds.set(lookup, allowed);
  return allowed;
}

function isAllowed(allowed: Allowed, query: QueryState): boolean {
  return (
    hasValidSort(query, allowed.thenByFields) &&
    allowed.sortFields.includes(query.sort[0].field) &&
    hasFilterOps(allowed.filterOps, query) &&
    (query.search === null || allowed.searchFields.length > 0) &&
    isGroupShape(query.group) &&
    query.group.every((key) => allowed.groupFields.includes(key))
  );
}

// The server names why the indexes refuse a query, so an agent or a log reads the same reason code the browser shows beside the control.
function validateAnswered(
  lookup: IndexLookup,
  query: QueryState,
): Problem | null {
  if (!lookup.combine && isCombineOr(query)) {
    return { code: "combine_unindexed", params: {} };
  }
  if (!lookup.search && query.search !== null) {
    return { code: "search_unindexed", params: {} };
  }
  if (!lookup.group && query.group.length > 0) {
    return { code: "group_unindexed", params: { field: query.group[0] } };
  }
  const filter = query.filters.find(
    (item) => !isOpAnswered(lookup, item.field, item.op),
  );
  if (filter) {
    return {
      code: "filter_unindexed",
      params: { field: filter.field, op: filter.op },
    };
  }
  if (!isSortAnswered(lookup, query.sort)) {
    const code =
      query.sort.length > 1 && isSortAnswered(lookup, query.sort.slice(0, 1))
        ? "then_by_unindexed"
        : "sort_unindexed";
    return { code, params: { field: query.sort[query.sort.length - 1].field } };
  }
  return null;
}

function validateQuery(
  lookup: IndexLookup,
  allowed: Allowed,
  query: QueryState,
): Problem | null {
  if (!isAllowed(allowed, query)) {
    return { code: "unindexed_query", params: {} };
  }
  return validateAnswered(lookup, query);
}

export function validateQueryIndexes(
  def: IndexedGridDef,
  query: QueryState,
): Problem | null {
  const lookup = readIndexLookup(def);
  return validateQuery(lookup, listAllowed(def, lookup), query);
}

// An exact count, the totals and the facets each read every matching row, so they run only where nothing waits on an index.
export function validateSummary(
  def: IndexedGridDef,
  summary: SummaryType,
): Problem | null {
  return readIndexLookup(def).summaries
    ? null
    : { code: `${summary}_unindexed`, params: {} };
}

export function isQueryRunnable(
  def: IndexedGridDef,
  query: QueryState,
): boolean {
  return validateQueryIndexes(def, query) === null;
}

export function listGridCapabilities(
  def: IndexedGridDef,
  holdsAllRows = false,
): DataSourceCapabilities {
  const lookup = readIndexLookup(def, holdsAllRows);
  const allowed = listAllowed(def, lookup);
  return {
    ...allowed,
    holdsAllRows,
    enforcesIndexes: !lookup.summaries,
    combineOr: true,
    sortOrders:
      lookup.orders === null
        ? []
        : lookup.orders.filter((order) => order.length > 1),
    canRun: (query) => validateQuery(lookup, allowed, query) === null,
  };
}
