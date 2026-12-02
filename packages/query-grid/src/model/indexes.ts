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
  listIndexKinds,
  resolveFieldKind,
  type FilterOp,
} from "./operators.ts";
import { GROUP_MAX, SORT_MAX, type QueryState } from "./query-state.ts";
import type { DataSourceCapabilities } from "./capabilities.ts";
import type { Problem } from "./problems.ts";

// What the lookup reads: the fields a grid offers at all, which of them each index kind covers (negated for an operator no index answers), the orders a then-by may follow (null for any), and whether Match any, the search, grouping and the summaries run.
interface Coverage {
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

export type SummaryKind = "count" | "totals" | "facets";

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

function readDeclaredCoverage(indexes: IndexDef[]): Coverage {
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

function coverEverything(fields: string[], holdsAllRows: boolean): Coverage {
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

const coverages = new WeakMap<IndexedGridDef, Coverage>();
const heldCoverages = new WeakMap<IndexedGridDef, Coverage>();
const alloweds = new WeakMap<Coverage, Allowed>();

function buildCoverage(def: IndexedGridDef, holdsAllRows: boolean): Coverage {
  if (holdsAllRows) {
    return coverEverything(
      listReadFields(def).map((field) => field.key),
      true,
    );
  }
  const declared = readDeclaredCoverage(listGridIndexes(def));
  return isIndexEnforced(def)
    ? declared
    : coverEverything(declared.fields, false);
}

// Enforced, the declared indexes are the input as they stand; not enforced, every field an index declares takes every index kind; a client grid holds its rows, so every field does.
function readCoverage(def: IndexedGridDef, holdsAllRows = false): Coverage {
  const cache = holdsAllRows ? heldCoverages : coverages;
  const coverage = cache.get(def) ?? buildCoverage(def, holdsAllRows);
  cache.set(def, coverage);
  return coverage;
}

// Each operator names the index kinds that answer it, so whether a field takes an operator is a lookup in what covers it, never a guess at cost.
function isOpCovered(coverage: Coverage, key: string, op: FilterOp): boolean {
  const kinds = listIndexKinds(op);
  if (kinds.length === 0) {
    return coverage.negated.includes(key);
  }
  return kinds.some((kind) => {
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

export function isOpIndexed(
  def: IndexedGridDef,
  key: string,
  op: FilterOp,
): boolean {
  return isOpCovered(readCoverage(def), key, op);
}

// A keyset needs a value in every row, so a nullable column and a list never sort a server grid; a source holding every row sorts any column.
function isSortable(field: BaseFieldDef, holdsAllRows: boolean): boolean {
  return holdsAllRows || (!field.nullable && !isOverlapField(field));
}

function listSortFields(def: BaseGridDef, coverage: Coverage): string[] {
  return listReadFields(def)
    .filter(
      (field) =>
        coverage.fields.includes(field.key) &&
        getSortField(def, field.key) !== null &&
        isSortable(field, coverage.holdsAllRows),
    )
    .map((field) => field.key);
}

// Manual order is never one column of several, and the key already ends every order on a server grid.
function listCoveredThenBy(def: BaseGridDef, coverage: Coverage): string[] {
  const key = resolveKeyField(def);
  const reorder = getReorderField(def)?.key;
  return listSortFields(def, coverage).filter(
    (field) => field !== reorder && (coverage.holdsAllRows || field !== key),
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

function buildAllowed(def: BaseGridDef, coverage: Coverage): Allowed {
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

function listAllowed(def: BaseGridDef, coverage: Coverage): Allowed {
  const allowed = alloweds.get(coverage) ?? buildAllowed(def, coverage);
  alloweds.set(coverage, allowed);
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

// The server names why the coverage refuses a query, so an agent or a log reads the same reason code the browser shows beside the control.
function validateCovered(
  coverage: Coverage,
  query: QueryState,
): Problem | null {
  if (!coverage.combine && isCombineOr(query)) {
    return { code: "combine_unindexed", params: {} };
  }
  if (!coverage.search && query.search !== null) {
    return { code: "search_unindexed", params: {} };
  }
  if (!coverage.group && query.group.length > 0) {
    return { code: "group_unindexed", params: { field: query.group[0] } };
  }
  const filter = query.filters.find(
    (item) => !isOpCovered(coverage, item.field, item.op),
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
  return validateQuery(coverage, listAllowed(def, coverage), query);
}

// An exact count, the totals and the facets each read every matching row, so they run only where nothing waits on an index.
export function validateSummary(
  def: IndexedGridDef,
  kind: SummaryKind,
): Problem | null {
  return readCoverage(def).summaries
    ? null
    : { code: `${kind}_unindexed`, params: {} };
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
    enforcesIndexes: !coverage.summaries,
    combineOr: coverage.combine,
    sortOrders:
      coverage.orders === null
        ? []
        : coverage.orders.filter((order) => order.length > 1),
    canRun: (query) => validateQuery(coverage, allowed, query) === null,
  };
}
