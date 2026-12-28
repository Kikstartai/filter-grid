import {
  decodeQuery,
  encodeQuery,
  listQueryKeys,
  type QueryKey,
} from "./query-url.ts";
import {
  normalizeEdit,
  normalizeQuery,
  type QueryStore,
} from "./query-store.ts";
import type { DataSourceCapabilities } from "./capabilities.ts";
import type { BaseGridDef } from "./grid-def.ts";
import type { QueryState } from "./query-state.ts";
import {
  getEditViewType,
  normalizeViewType,
  type GridViewType,
} from "./view-types.ts";

const VIEW_TYPE_KEY: QueryKey = { name: "view-type", repeated: false };
const EDIT_KEY: QueryKey = { name: "edit", repeated: false };
const ROW_KEY: QueryKey = { name: "row", repeated: false };
const EDIT_ON = "1";

export type UrlValues = Record<string, string | string[] | null>;

export interface UrlState {
  query: QueryState;
  viewType: GridViewType;
  edit: boolean;
  row: string | null;
}

function listUrlKeys(capabilities: DataSourceCapabilities): QueryKey[] {
  return [...listQueryKeys(capabilities), VIEW_TYPE_KEY, EDIT_KEY, ROW_KEY];
}

function urlName(key: QueryKey, prefix: string): string {
  return prefix ? `${prefix}.${key.name}` : key.name;
}

export function getViewTypeUrlName(prefix: string): string {
  return urlName(VIEW_TYPE_KEY, prefix);
}

export function getEditUrlParam(prefix: string): [string, string] {
  return [urlName(EDIT_KEY, prefix), EDIT_ON];
}

export function listUrlNames(
  capabilities: DataSourceCapabilities,
  prefix = "",
): string[] {
  return listUrlKeys(capabilities).map((key) => urlName(key, prefix));
}

export function replaceUrlValues(
  search: string,
  capabilities: DataSourceCapabilities,
  prefix: string,
  values: UrlValues,
): string {
  const params = new URLSearchParams(search);
  for (const name of listUrlNames(capabilities, prefix)) {
    params.delete(name);
  }
  for (const [name, value] of Object.entries(values)) {
    for (const item of [value ?? []].flat()) {
      params.append(name, item);
    }
  }
  return params.toString();
}

export function toQueryString(
  capabilities: DataSourceCapabilities,
  values: UrlValues,
  prefix = "",
): string {
  const params = new URLSearchParams();
  for (const key of listUrlKeys(capabilities)) {
    for (const item of [values[urlName(key, prefix)] ?? []].flat()) {
      params.append(key.name, item);
    }
  }
  return params.toString();
}

export function toPrefixedValues(
  capabilities: DataSourceCapabilities,
  queryString: string,
  prefix: string,
): UrlValues {
  const params = new URLSearchParams(queryString);
  return Object.fromEntries(
    listUrlKeys(capabilities).map((key) => [
      urlName(key, prefix),
      key.repeated ? params.getAll(key.name) : params.get(key.name),
    ]),
  );
}

export function normalizeQueryString(
  capabilities: DataSourceCapabilities,
  queryString: string,
  prefix: string,
): string {
  const params = new URLSearchParams(queryString);
  const own = new URLSearchParams();
  for (const key of listUrlKeys(capabilities)) {
    for (const value of params.getAll(urlName(key, prefix))) {
      own.append(key.name, value);
    }
  }
  return own.toString();
}

export function readUrlState(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  queryString: string,
  defaultViewType: GridViewType = capabilities.viewTypes[0],
): UrlState {
  const params = new URLSearchParams(queryString);
  const edit = params.get(EDIT_KEY.name) === EDIT_ON;
  // An edit link that names no view opens the one view Edit mode runs on, whatever the default.
  const viewType = normalizeViewType(
    capabilities,
    params.get(VIEW_TYPE_KEY.name),
    (edit ? getEditViewType(capabilities) : null) ?? defaultViewType,
  );
  const query = normalizeQuery(def, capabilities, decodeQuery(def, params));
  const row = params.get(ROW_KEY.name) || null;
  return normalizeEdit({ query, viewType, edit, row });
}

// With no default to leave out, the view type is always written.
export function toUrlValues(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  state: UrlState,
  prefix = "",
  defaultViewType: GridViewType | null = capabilities.viewTypes[0],
): UrlValues {
  const params = encodeQuery(def, state.query);
  if (state.viewType !== defaultViewType) {
    params.set(VIEW_TYPE_KEY.name, state.viewType);
  }
  if (state.edit) {
    params.set(EDIT_KEY.name, EDIT_ON);
  }
  if (state.row !== null) {
    params.set(ROW_KEY.name, state.row);
  }
  return Object.fromEntries(
    listUrlKeys(capabilities).map((key) => [
      urlName(key, prefix),
      key.repeated ? params.getAll(key.name) : params.get(key.name),
    ]),
  );
}

export function encodeUrlState(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  state: UrlState,
  defaultViewType: GridViewType | null = capabilities.viewTypes[0],
): string {
  return toQueryString(
    capabilities,
    toUrlValues(def, capabilities, state, "", defaultViewType),
  );
}

export function readStoreState(query: QueryStore): UrlState {
  return {
    query: query.getQuery(),
    viewType: query.getViewType(),
    edit: query.getEdit(),
    row: query.getOpenRow(),
  };
}

// What a saved view holds: the query and the view type, never Edit mode or the open row. The view type is always named, so a view keeps it when the application's default changes.
export function encodeViewState(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  query: QueryState,
  viewType: GridViewType,
): string {
  return encodeUrlState(
    def,
    capabilities,
    { query, viewType, edit: false, row: null },
    null,
  );
}

export function encodeView(query: QueryStore): string {
  return encodeViewState(
    query.def,
    query.capabilities,
    query.getQuery(),
    query.getViewType(),
  );
}

export function toStoreUrlValues(
  query: QueryStore,
  prefix = "",
  state: UrlState = readStoreState(query),
): UrlValues {
  return toUrlValues(
    query.def,
    query.capabilities,
    state,
    prefix,
    query.defaultViewType,
  );
}

export function encodeStore(query: QueryStore): string {
  return toQueryString(query.capabilities, toStoreUrlValues(query));
}
