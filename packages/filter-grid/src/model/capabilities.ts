import {
  getField,
  getReorderField,
  getSortField,
  listReadFields,
  listSearchFields,
  type BaseFieldDef,
  type BaseGridDef,
} from "./grid-def.ts";
import {
  listFilterDefOps,
  listGridFilters,
  listSortableFields,
} from "./grid-filters.ts";
import {
  isLiteralOp,
  resolveFilterType,
  resolveGroupOp,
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

// A list has no order a reader would recognise, so a list field sorts in no source; a blank sorts last ascending and first descending everywhere.
function isSortable(field: BaseFieldDef): boolean {
  return !isOverlapField(field);
}

// A field sorts where the def's sorts name it, where the default order names it, or as manual order.
function isSortChoice(def: BaseGridDef, field: BaseFieldDef): boolean {
  return (
    listSortableFields(def).includes(field) ||
    def.reorderField === field.key ||
    def.defaultSort.some((sort) => sort.field === field.key)
  );
}

function listSortFields(def: BaseGridDef): string[] {
  return listReadFields(def)
    .filter(
      (field) =>
        getSortField(def, field.key) !== null &&
        isSortChoice(def, field) &&
        isSortable(field),
    )
    .map((field) => field.key);
}

// Manual order is never one column of several.
function listThenByFields(def: BaseGridDef): string[] {
  const reorder = getReorderField(def)?.key;
  return listSortFields(def).filter((field) => field !== reorder);
}

// A source answers a period as the between the browser resolves it to.
// A period, and on or before a day of a datetime, reach a source as a between.
function listSourceOps(field: BaseFieldDef, ops: FilterOp[]): FilterOp[] {
  const own = ops.filter((op) => !isLiteralOp(field, op));
  const rewritten =
    ops.some((op) => isLiteralOp(field, op)) ||
    (field.type === "datetime" && own.includes("lte"));
  return rewritten && !own.includes("between") ? [...own, "between"] : own;
}

function listGridFilterOps(def: BaseGridDef): Record<string, FilterOp[]> {
  return Object.fromEntries(
    listGridFilters(def)
      .flatMap((filter) => {
        const field = getField(def, filter.field);
        return field
          ? [
              [
                field.key,
                listSourceOps(field, listFilterDefOps(field, filter)),
              ] as const,
            ]
          : [];
      })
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

function listGroupableFields<F extends BaseFieldDef>(def: BaseGridDef<F>): F[] {
  return (def.groups ?? []).flatMap((key) => {
    const field = getField(def, key);
    return field && isGroupField(field) ? [field] : [];
  });
}

// A list field's blank group is the list holding blank; any other field's is the blank operator.
function listGroupOps(field: BaseFieldDef): FilterOp[] {
  const op = resolveGroupOp(field);
  return field.nullable && op !== "in" ? [op, "blank"] : [op];
}

export function listFieldGroupOps(def: BaseGridDef, key: string): FilterOp[] {
  const field = listGroupableFields(def).find((item) => item.key === key);
  return field ? listGroupOps(field) : [];
}

function hasFilterOps(
  filterOps: Record<string, FilterOp[]>,
  groupOps: Record<string, FilterOp[]>,
  query: QueryState,
): boolean {
  return query.filters.every(
    (filter) =>
      (Object.hasOwn(filterOps, filter.field) &&
        filterOps[filter.field].includes(filter.op)) ||
      (Object.hasOwn(groupOps, filter.field) &&
        groupOps[filter.field].includes(filter.op)),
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
  const groupable = listGroupableFields(def);
  const groupFields = groupable.map((field) => field.key);
  const groupOps = Object.fromEntries(
    groupable.map((field) => [field.key, listGroupOps(field)] as const),
  );
  const sortFields = listSortFields(def);
  const thenByFields = listThenByFields(def);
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
      hasFilterOps(filterOps, groupOps, query) && isReadableQuery(def, query),
  };
}

// A source reads the query a wrapper built, the scope ANDed in, so it holds each filter only to its field's filter type (validateFilterOps); which filters the user may pick is the def's filters, held where the user acts.
export function isReadableQuery(def: BaseGridDef, query: QueryState): boolean {
  const { sortFields, thenByFields, searchFields, groupFields } =
    listGridCapabilities(def);
  return (
    hasValidSort(query, thenByFields) &&
    sortFields.includes(query.sort[0].field) &&
    (query.search === null || searchFields.length > 0) &&
    isGroupShape(query.group) &&
    query.group.every((key) => groupFields.includes(key))
  );
}

// What the query contract can express on this grid: every operator of each listed filter's filter type, every sortable column as a sort, every field the def's groups name as a group. Whether it runs is the application's answer.
export function listGridCapabilities(
  def: BaseGridDef,
  holdsAllRows = false,
): DataSourceCapabilities {
  const cache = holdsAllRows ? builtHeld : built;
  const capabilities = cache.get(def) ?? buildCapabilities(def, holdsAllRows);
  cache.set(def, capabilities);
  return capabilities;
}
