import {
  getReorderField,
  isAllOperationsAllowed,
  resolveKeyField,
  listArrayIndexed,
  listGridIndexes,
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
  listIndexKinds,
  resolveFieldKind,
  type FilterOp,
} from "./operators.ts";
import { GROUP_MAX, SORT_MAX, type QueryState } from "./query-state.ts";
import type { DataSourceCapabilities } from "./capabilities.ts";
import type { Problem } from "./problems.ts";

interface IndexLookup {
  filtered: string[];
  led: string[];
  texts: string[];
  arrays: string[];
  orders: string[][];
}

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

const lookups = new WeakMap<IndexedGridDef, IndexLookup>();

function readLookup(def: IndexedGridDef): IndexLookup {
  const known = lookups.get(def);
  if (known) {
    return known;
  }
  const indexes = listGridIndexes(def);
  const sorts = listSortIndexes(indexes);
  const lookup: IndexLookup = {
    filtered: unique(sorts.flatMap((index) => index.filter)),
    led: unique(sorts.map((index) => index.sort[0])),
    texts: listTextIndexed(indexes),
    arrays: listArrayIndexed(indexes),
    orders: sorts.map((index) => index.sort),
  };
  lookups.set(def, lookup);
  return lookup;
}

// Each operator names the index kinds that answer it, so whether a field takes an operator is a lookup in the declared indexes, never a guess at cost.
function isOpIndexedIn(
  lookup: IndexLookup,
  key: string,
  op: FilterOp,
): boolean {
  return listIndexKinds(op).some((kind) => {
    switch (kind) {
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
  return isOpIndexedIn(readLookup(def), key, op);
}

export function listSortOrders(indexes: IndexDef[]): string[][] {
  const orders = new Map<string, string[]>();
  for (const index of listSortIndexes(indexes)) {
    if (index.sort.length > 1) {
      orders.set(index.sort.join(">"), index.sort);
    }
  }
  return [...orders.values()];
}

// A keyset needs a value in every row, so a nullable column and a list never sort a server grid; a source holding every row sorts any column.
function isSortable(field: BaseFieldDef, holdsAllRows: boolean): boolean {
  return holdsAllRows || (!field.nullable && !isOverlapField(field));
}

export function listThenByFields(
  def: BaseGridDef,
  holdsAllRows = false,
): string[] {
  return def.fields
    .filter(
      (field) =>
        isSortable(field, holdsAllRows) &&
        (holdsAllRows || field.key !== resolveKeyField(def)),
    )
    .map((field) => field.key);
}

function listLeadSortFields(def: BaseGridDef, holdsAllRows: boolean): string[] {
  const reorder = getReorderField(def);
  const fields = def.fields
    .filter((field) => isSortable(field, holdsAllRows))
    .map((field) => field.key);
  return reorder ? [...fields, reorder.key] : fields;
}

export function hasValidSort(query: QueryState, allowed: string[]): boolean {
  const keys = query.sort.map((sort) => sort.field);
  return (
    keys.length > 0 &&
    keys.length <= SORT_MAX &&
    new Set(keys).size === keys.length &&
    keys.slice(1).every((key) => allowed.includes(key))
  );
}

// One btree read forward or backward gives every column the same direction, so a then-by is answered only along a declared order, all one way.
function isSortIndexed(lookup: IndexLookup, sort: SortState[]): boolean {
  const [lead] = sort;
  if (sort.length === 1) {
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
  const kind = resolveFieldKind(field);
  return (
    (kind === "choice" || kind === "text") &&
    (field.type !== "id" || field.lookup !== undefined)
  );
}

export function listGroupFields(fields: BaseFieldDef[]): string[] {
  return fields.filter(isGroupField).map((field) => field.key);
}

export function isTextField(field: BaseFieldDef): boolean {
  return resolveFieldKind(field) === "text";
}

export function isOverlapField(field: BaseFieldDef): boolean {
  return field.type === "array";
}

export function isCombineOr(query: QueryState): boolean {
  return query.combine === "or" && query.filters.length > 1;
}

export function listFilterOps(def: BaseGridDef): Record<string, FilterOp[]> {
  return Object.fromEntries(
    def.fields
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

export function hasFilterOps(
  filterOps: Record<string, FilterOp[]>,
  query: QueryState,
): boolean {
  return query.filters.every(
    (filter) =>
      Object.hasOwn(filterOps, filter.field) &&
      filterOps[filter.field].includes(filter.op),
  );
}

export function isGroupShape(group: string[]): boolean {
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

function listAllowed(def: BaseGridDef, holdsAllRows = false): Allowed {
  return {
    filterOps: listFilterOps(def),
    groupFields: listGroupFields(def.fields),
    sortFields: listLeadSortFields(def, holdsAllRows),
    thenByFields: listThenByFields(def, holdsAllRows),
    searchFields: listSearchFields(def),
  };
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

// The server names why the declared indexes refuse a query, so an agent or a log reads the same reason code the browser shows beside the control.
function validateIndexed(
  lookup: IndexLookup,
  query: QueryState,
): Problem | null {
  if (isCombineOr(query)) {
    return { code: "combine_unindexed", params: {} };
  }
  if (query.search !== null) {
    return { code: "search_unindexed", params: {} };
  }
  if (query.group.length > 0) {
    return { code: "group_unindexed", params: { field: query.group[0] } };
  }
  const filter = query.filters.find(
    (item) => !isOpIndexedIn(lookup, item.field, item.op),
  );
  if (filter) {
    return {
      code: "filter_unindexed",
      params: { field: filter.field, op: filter.op },
    };
  }
  if (!isSortIndexed(lookup, query.sort)) {
    const code =
      query.sort.length > 1 && isSortIndexed(lookup, query.sort.slice(0, 1))
        ? "then_by_unindexed"
        : "sort_unindexed";
    return { code, params: { field: query.sort[query.sort.length - 1].field } };
  }
  return null;
}

export function isQueryRunnable(
  def: IndexedGridDef,
  query: QueryState,
): boolean {
  return validateQueryIndexes(def, query) === null;
}

export function validateQueryIndexes(
  def: IndexedGridDef,
  query: QueryState,
): Problem | null {
  if (!isAllowed(listAllowed(def), query)) {
    return { code: "unindexed_query", params: {} };
  }
  if (isAllOperationsAllowed(def)) {
    return null;
  }
  return validateIndexed(readLookup(def), query);
}

export function listGridCapabilities(
  def: IndexedGridDef,
  holdsAllRows = false,
): DataSourceCapabilities {
  const allowed = listAllowed(def, holdsAllRows);
  const allowAll = holdsAllRows || isAllOperationsAllowed(def);
  const lookup = readLookup(def);
  return {
    ...allowed,
    holdsAllRows,
    allowsAllOperations: allowAll,
    combineOr: true,
    sortOrders: allowAll ? [] : listSortOrders(listGridIndexes(def)),
    canRun: (query) =>
      isAllowed(allowed, query) &&
      (allowAll || validateIndexed(lookup, query) === null),
  };
}
