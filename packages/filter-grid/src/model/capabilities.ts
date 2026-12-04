import {
  getField,
  getReorderField,
  getSortField,
  listReadFields,
  listSearchFields,
  resolveKeyField,
  type BaseFieldDef,
  type BaseGridDef,
} from "./grid-def.ts";
import { listGridFilters } from "./grid-filters.ts";
import {
  isLiteralOp,
  listFieldOps,
  resolveFilterType,
  type FilterOp,
} from "./operators.ts";
import { GROUP_MAX, SORT_MAX, type QueryState } from "./query-state.ts";

export interface DataSourceCapabilities {
  holdsAllRows: boolean;
  combineOr: boolean;
  allows: (query: QueryState) => boolean;
  filterOps: Record<string, FilterOp[]>;
  groupFields: string[];
  sortFields: string[];
  thenByFields: string[];
  searchFields: string[];
}

export function listAllowedOps(
  capabilities: DataSourceCapabilities,
  key: string,
): FilterOp[] {
  return Object.hasOwn(capabilities.filterOps, key)
    ? capabilities.filterOps[key]
    : [];
}

export function listFilterFields<F extends BaseFieldDef>(
  def: BaseGridDef<F>,
  capabilities: DataSourceCapabilities,
  keys?: string[],
): F[] {
  const fields = keys
    ? keys.flatMap((key) => getField(def, key) ?? [])
    : def.fields;
  return fields.filter(
    (field) => listAllowedOps(capabilities, field.key).length > 0,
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

export function isOverlapField(field: BaseFieldDef): boolean {
  return field.type === "array";
}

export function isCombineOr(query: QueryState): boolean {
  return query.combine === "or" && query.filters.length > 1;
}

// A server grid pages by the last row's sort values, so a column that may be blank or holds a list never sorts one; a source holding every row sorts any column.
function isSortable(field: BaseFieldDef, holdsAllRows: boolean): boolean {
  return holdsAllRows || (!field.nullable && !isOverlapField(field));
}

// A field sorts where the def marks it sortable, where the default order names it, or as manual order.
function isSortChoice(def: BaseGridDef, field: BaseFieldDef): boolean {
  return (
    field.sortable === true ||
    def.reorderField === field.key ||
    def.defaultSort.some((sort) => sort.field === field.key)
  );
}

function listSortFields(def: BaseGridDef, holdsAllRows: boolean): string[] {
  return listReadFields(def)
    .filter(
      (field) =>
        getSortField(def, field.key) !== null &&
        isSortChoice(def, field) &&
        isSortable(field, holdsAllRows),
    )
    .map((field) => field.key);
}

// Manual order is never one column of several, and a server grid's order already ends on the key.
function listThenByFields(def: BaseGridDef, holdsAllRows: boolean): string[] {
  const key = resolveKeyField(def);
  const reorder = getReorderField(def)?.key;
  return listSortFields(def, holdsAllRows).filter(
    (field) => field !== reorder && (holdsAllRows || field !== key),
  );
}

function listGridFilterOps(def: BaseGridDef): Record<string, FilterOp[]> {
  return Object.fromEntries(
    listGridFilters(def)
      .flatMap((filter) => getField(def, filter.field) ?? [])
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

function hasValidSort(query: QueryState, thenBy: string[]): boolean {
  const keys = query.sort.map((sort) => sort.field);
  return (
    keys.length > 0 &&
    keys.length <= SORT_MAX &&
    new Set(keys).size === keys.length &&
    keys.slice(1).every((key) => thenBy.includes(key))
  );
}

// The operators a group's rows are read with, which a grouping field takes whether or not it is one of the grid's filters.
function listGroupOps(field: BaseFieldDef): FilterOp[] {
  const filterType = resolveFilterType(field);
  const equal: FilterOp =
    filterType === "choice" || filterType === "array" ? "in" : "eq";
  return field.nullable ? [equal, "blank"] : [equal];
}

function hasFilterOps(
  filterOps: Record<string, FilterOp[]>,
  groupOps: Record<string, FilterOp[]>,
  query: QueryState,
): boolean {
  return query.filters.every(
    (filter) =>
      filterOps[filter.field]?.includes(filter.op) ||
      groupOps[filter.field]?.includes(filter.op),
  );
}

function isGroupShape(group: string[]): boolean {
  return (
    group.length <= GROUP_MAX &&
    group.every((key, at) => group.indexOf(key) === at)
  );
}

const built = new WeakMap<BaseGridDef, DataSourceCapabilities>();
const builtHeld = new WeakMap<BaseGridDef, DataSourceCapabilities>();

function buildCapabilities(
  def: BaseGridDef,
  holdsAllRows: boolean,
): DataSourceCapabilities {
  const filterOps = listGridFilterOps(def);
  const groupable = listReadFields(def).filter(isGroupField);
  const groupFields = groupable.map((field) => field.key);
  const groupOps = Object.fromEntries(
    groupable.map((field) => [field.key, listGroupOps(field)] as const),
  );
  const sortFields = listSortFields(def, holdsAllRows);
  const thenByFields = listThenByFields(def, holdsAllRows);
  const searchFields = listSearchFields(def);
  return {
    holdsAllRows,
    combineOr: true,
    filterOps,
    groupFields,
    sortFields,
    thenByFields,
    searchFields,
    allows: (query) =>
      hasValidSort(query, thenByFields) &&
      sortFields.includes(query.sort[0].field) &&
      hasFilterOps(filterOps, groupOps, query) &&
      (query.search === null || searchFields.length > 0) &&
      isGroupShape(query.group) &&
      query.group.every((key) => groupFields.includes(key)),
  };
}

// What the query contract can express on this grid: every operator of each listed filter's filter type, every sortable column as a sort, every choice or text field as a group. Whether it runs is the application's answer.
export function listGridCapabilities(
  def: BaseGridDef,
  holdsAllRows = false,
): DataSourceCapabilities {
  const cache = holdsAllRows ? builtHeld : built;
  const capabilities = cache.get(def) ?? buildCapabilities(def, holdsAllRows);
  cache.set(def, capabilities);
  return capabilities;
}
