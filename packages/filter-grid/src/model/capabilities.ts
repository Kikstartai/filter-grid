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

export function isTextField(field: BaseFieldDef): boolean {
  return resolveFilterType(field) === "text";
}

export function isOverlapField(field: BaseFieldDef): boolean {
  return field.type === "array";
}

export function isCombineOr(query: QueryState): boolean {
  return query.combine === "or" && query.filters.length > 1;
}

// A row holds many values of a list, so a list orders nothing unless every row is at hand to compare.
function isSortable(field: BaseFieldDef, holdsAllRows: boolean): boolean {
  return holdsAllRows || !isOverlapField(field);
}

function listSortFields(def: BaseGridDef, holdsAllRows: boolean): string[] {
  return listReadFields(def)
    .filter(
      (field) =>
        getSortField(def, field.key) !== null &&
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

function hasValidSort(query: QueryState, thenBy: string[]): boolean {
  const keys = query.sort.map((sort) => sort.field);
  return (
    keys.length > 0 &&
    keys.length <= SORT_MAX &&
    new Set(keys).size === keys.length &&
    keys.slice(1).every((key) => thenBy.includes(key))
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

const built = new WeakMap<BaseGridDef, DataSourceCapabilities>();
const builtHeld = new WeakMap<BaseGridDef, DataSourceCapabilities>();

function buildCapabilities(
  def: BaseGridDef,
  holdsAllRows: boolean,
): DataSourceCapabilities {
  const filterOps = listGridFilterOps(def);
  const groupFields = listReadFields(def)
    .filter(isGroupField)
    .map((field) => field.key);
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
      hasFilterOps(filterOps, query) &&
      (query.search === null || searchFields.length > 0) &&
      isGroupShape(query.group) &&
      query.group.every((key) => groupFields.includes(key)),
  };
}

// What the query contract can express on this grid: every operator of each field's filter type, every column as a sort, every choice or text field as a group. Whether it runs is the application's answer.
export function listGridCapabilities(
  def: BaseGridDef,
  holdsAllRows = false,
): DataSourceCapabilities {
  const cache = holdsAllRows ? builtHeld : built;
  const capabilities = cache.get(def) ?? buildCapabilities(def, holdsAllRows);
  cache.set(def, capabilities);
  return capabilities;
}
