import {
  getReorderField,
  getSortField,
  isIndexEnforced,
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

// What the lookup reads: the fields a grid offers at all, which of them each index kind covers, the orders a then-by may follow (null for any), and whether Match any, the search, grouping and the live summaries run.
interface Coverage {
  fields: string[];
  filtered: string[];
  led: string[];
  texts: string[];
  arrays: string[];
  orders: string[][] | null;
  live: boolean;
  holdsAllRows: boolean;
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

function listCoveredFields(indexes: IndexDef[]): string[] {
  return unique(
    indexes.flatMap((index) => {
      if ("text" in index) {
        return [index.text];
      }
      if ("array" in index) {
        return [index.array];
      }
      return [...index.filter, ...index.sort];
    }),
  );
}

function readDeclaredCoverage(def: IndexedGridDef): Coverage {
  const indexes = listGridIndexes(def);
  const sorts = listSortIndexes(indexes);
  return {
    fields: listCoveredFields(indexes),
    filtered: unique(sorts.flatMap((index) => index.filter)),
    led: unique(sorts.map((index) => index.sort[0])),
    texts: listTextIndexed(indexes),
    arrays: listArrayIndexed(indexes),
    orders: sorts.map((index) => index.sort),
    live: false,
    holdsAllRows: false,
  };
}

function coverEverything(fields: string[], holdsAllRows: boolean): Coverage {
  return {
    fields,
    filtered: fields,
    led: fields,
    texts: fields,
    arrays: fields,
    orders: null,
    live: true,
    holdsAllRows,
  };
}

const coverages = new WeakMap<IndexedGridDef, Coverage>();
const heldCoverages = new WeakMap<IndexedGridDef, Coverage>();

// Enforced, the declared indexes are the input as they stand; not enforced, every field an index declares takes every index kind; a client grid holds its rows, so every field does.
function readCoverage(def: IndexedGridDef, holdsAllRows = false): Coverage {
  const cache = holdsAllRows ? heldCoverages : coverages;
  const known = cache.get(def);
  if (known) {
    return known;
  }
  const declared = readDeclaredCoverage(def);
  const reorder = getReorderField(def)?.key;
  const every = def.fields.map((field) => field.key);
  const coverage = holdsAllRows
    ? coverEverything(reorder ? [...every, reorder] : every, true)
    : isIndexEnforced(def)
      ? declared
      : coverEverything(declared.fields, false);
  cache.set(def, coverage);
  return coverage;
}

// Each operator names the index kinds that answer it, so whether a field takes an operator is a lookup in what covers it, never a guess at cost.
function isOpCovered(coverage: Coverage, key: string, op: FilterOp): boolean {
  return listIndexKinds(op).some((kind) => {
    switch (kind) {
      case "filter":
        return coverage.filtered.includes(key);
      case "sort":
        return coverage.led.includes(key);
      case "text":
        return coverage.texts.includes(key);
      case "array":
        return coverage.arrays.includes(key);
    }
  });
}

function isLiveOp(coverage: Coverage, key: string, op: FilterOp): boolean {
  return coverage.live
    ? coverage.fields.includes(key)
    : isOpCovered(coverage, key, op);
}

export function isOpIndexed(
  def: IndexedGridDef,
  key: string,
  op: FilterOp,
): boolean {
  return isLiveOp(readCoverage(def), key, op);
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

function listSortFields(def: BaseGridDef, coverage: Coverage): string[] {
  const reorder = getReorderField(def)?.key;
  const keys = def.fields.map((field) => field.key);
  return (reorder ? [...keys, reorder] : keys).filter((key) => {
    const field = getSortField(def, key);
    return (
      coverage.fields.includes(key) &&
      field !== null &&
      isSortable(field, coverage.holdsAllRows)
    );
  });
}

// Manual order is never one column of several, and the key already ends every order on a server grid.
function listCoveredThenBy(def: BaseGridDef, coverage: Coverage): string[] {
  const key = resolveKeyField(def);
  const reorder = getReorderField(def)?.key;
  return listSortFields(def, coverage).filter(
    (field) => field !== reorder && (coverage.holdsAllRows || field !== key),
  );
}

export function listThenByFields(def: IndexedGridDef): string[] {
  return listCoveredThenBy(def, readCoverage(def));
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

// One btree read forward or backward gives every column the same direction, so a then-by follows a declared order, all one way, unless any order is covered.
function isSortCovered(coverage: Coverage, sort: SortState[]): boolean {
  const [lead] = sort;
  if (sort.length === 1 || coverage.orders === null) {
    return coverage.led.includes(lead.field);
  }
  return coverage.orders.some(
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

export function isTextField(field: BaseFieldDef): boolean {
  return resolveFieldKind(field) === "text";
}

export function isOverlapField(field: BaseFieldDef): boolean {
  return field.type === "array";
}

export function isCombineOr(query: QueryState): boolean {
  return query.combine === "or" && query.filters.length > 1;
}

function listCoveredFieldDefs(
  def: BaseGridDef,
  coverage: Coverage,
): BaseFieldDef[] {
  return def.fields.filter((field) => coverage.fields.includes(field.key));
}

function listCoveredFilterOps(
  def: BaseGridDef,
  coverage: Coverage,
): Record<string, FilterOp[]> {
  return Object.fromEntries(
    listCoveredFieldDefs(def, coverage)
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

export function listFilterOps(def: IndexedGridDef): Record<string, FilterOp[]> {
  return listCoveredFilterOps(def, readCoverage(def));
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

function listAllowed(def: BaseGridDef, coverage: Coverage): Allowed {
  return {
    filterOps: listCoveredFilterOps(def, coverage),
    groupFields: listCoveredFieldDefs(def, coverage)
      .filter(isGroupField)
      .map((field) => field.key),
    sortFields: listSortFields(def, coverage),
    thenByFields: listCoveredThenBy(def, coverage),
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

// The server names why the coverage refuses a query, so an agent or a log reads the same reason code the browser shows beside the control.
function validateCovered(
  coverage: Coverage,
  query: QueryState,
): Problem | null {
  if (!coverage.live && isCombineOr(query)) {
    return { code: "combine_unindexed", params: {} };
  }
  if (!coverage.live && query.search !== null) {
    return { code: "search_unindexed", params: {} };
  }
  if (!coverage.live && query.group.length > 0) {
    return { code: "group_unindexed", params: { field: query.group[0] } };
  }
  const filter = query.filters.find(
    (item) => !isLiveOp(coverage, item.field, item.op),
  );
  if (filter) {
    return {
      code: "filter_unindexed",
      params: { field: filter.field, op: filter.op },
    };
  }
  if (!isSortCovered(coverage, query.sort)) {
    const code =
      query.sort.length > 1 && isSortCovered(coverage, query.sort.slice(0, 1))
        ? "then_by_unindexed"
        : "sort_unindexed";
    return { code, params: { field: query.sort[query.sort.length - 1].field } };
  }
  return null;
}

function validateQuery(
  def: BaseGridDef,
  coverage: Coverage,
  allowed: Allowed,
  query: QueryState,
): Problem | null {
  if (!isAllowed(allowed, query)) {
    return { code: "unindexed_query", params: {} };
  }
  return validateCovered(coverage, query);
}

export function validateQueryIndexes(
  def: IndexedGridDef,
  query: QueryState,
): Problem | null {
  const coverage = readCoverage(def);
  return validateQuery(def, coverage, listAllowed(def, coverage), query);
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
  const coverage = readCoverage(def, holdsAllRows);
  const allowed = listAllowed(def, coverage);
  return {
    ...allowed,
    holdsAllRows,
    enforcesIndexes: !coverage.live,
    combineOr: true,
    sortOrders:
      coverage.orders === null
        ? []
        : coverage.orders.filter((order) => order.length > 1),
    canRun: (query) => validateQuery(def, coverage, allowed, query) === null,
  };
}
