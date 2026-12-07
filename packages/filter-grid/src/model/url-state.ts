import {
  decodeQuery,
  encodeQuery,
  listQueryKeys,
  type QueryKey,
} from "./query-url.ts";
import {
  DEFAULT_LAYOUT,
  normalizeEdit,
  normalizeLayout,
  normalizeQuery,
  type GridLayout,
  type QueryStore,
} from "./query-store.ts";
import type { DataSourceCapabilities } from "./capabilities.ts";
import type { BaseGridDef } from "./grid-def.ts";
import type { QueryState } from "./query-state.ts";

const LAYOUT_KEY: QueryKey = { name: "layout", repeated: false };
const EDIT_KEY: QueryKey = { name: "edit", repeated: false };
const EDIT_ON = "1";

export type UrlValues = Record<string, string | string[] | null>;

export interface UrlState {
  query: QueryState;
  layout: GridLayout;
  edit: boolean;
}

function listUrlKeys(capabilities: DataSourceCapabilities): QueryKey[] {
  return [...listQueryKeys(capabilities), LAYOUT_KEY, EDIT_KEY];
}

function urlName(key: QueryKey, prefix: string): string {
  return prefix ? `${prefix}.${key.name}` : key.name;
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
  defaultLayout: GridLayout = DEFAULT_LAYOUT,
): UrlState {
  const params = new URLSearchParams(queryString);
  const edit = params.get(EDIT_KEY.name) === EDIT_ON;
  // Edit mode exists only on the table, so an edit link that names no layout opens the table whatever the default.
  const layout = normalizeLayout(
    params.get(LAYOUT_KEY.name),
    edit ? "table" : normalizeLayout(defaultLayout),
  );
  const query = normalizeQuery(def, capabilities, decodeQuery(def, params));
  return normalizeEdit({ query, layout, edit });
}

export function toUrlValues(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  state: UrlState,
  prefix = "",
  defaultLayout: GridLayout = DEFAULT_LAYOUT,
): UrlValues {
  const params = encodeQuery(def, state.query);
  if (state.layout !== normalizeLayout(defaultLayout)) {
    params.set(LAYOUT_KEY.name, state.layout);
  }
  if (state.edit) {
    params.set(EDIT_KEY.name, EDIT_ON);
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
  defaultLayout: GridLayout = DEFAULT_LAYOUT,
): string {
  return toQueryString(
    capabilities,
    toUrlValues(def, capabilities, state, "", defaultLayout),
  );
}

export function readStoreState(query: QueryStore): UrlState {
  return {
    query: query.getQuery(),
    layout: query.getLayout(),
    edit: query.getEdit(),
  };
}

// What a saved view holds: the query and the layout, never Edit mode, written against the fixed default so a view survives a change of the application's default.
export function encodeView(query: QueryStore): string {
  return encodeUrlState(query.def, query.capabilities, {
    query: query.getQuery(),
    layout: query.getLayout(),
    edit: false,
  });
}

export function encodeStore(query: QueryStore): string {
  return encodeUrlState(
    query.def,
    query.capabilities,
    readStoreState(query),
    query.defaultLayout,
  );
}
