import { parseAsNativeArrayOf, parseAsString } from "nuqs";

import {
  decodeQuery,
  encodeQuery,
  GRID_VIEWS,
  listQueryKeys,
  normalizeQuery,
  type DataSourceCapabilities,
  type BaseGridDef,
  type GridView,
  type QueryKey,
  type QueryState,
  type QueryStore,
} from "@kikstart/query-grid";

const VIEW_KEY: QueryKey = { name: "view", repeated: false };
const EDIT_KEY: QueryKey = { name: "edit", repeated: false };
const EDIT_ON = "1";

export type UrlValues = Record<string, string | string[] | null>;

export interface UrlState {
  query: QueryState;
  view: GridView;
  edit?: boolean;
}

function listUrlKeys(capabilities: DataSourceCapabilities): QueryKey[] {
  return [...listQueryKeys(capabilities), VIEW_KEY, EDIT_KEY];
}

function urlName(key: QueryKey, prefix: string): string {
  return prefix ? `${prefix}.${key.name}` : key.name;
}

export function buildUrlParsers(
  capabilities: DataSourceCapabilities,
  prefix = "",
) {
  return Object.fromEntries(
    listUrlKeys(capabilities).map((key) => [
      urlName(key, prefix),
      key.repeated ? parseAsNativeArrayOf(parseAsString) : parseAsString,
    ]),
  );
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
): UrlState {
  const params = new URLSearchParams(queryString);
  const view =
    GRID_VIEWS.find((item) => item === params.get(VIEW_KEY.name)) ?? "grid";
  const query = normalizeQuery(def, capabilities, decodeQuery(def, params));
  const edit = view === "grid" && params.get(EDIT_KEY.name) === EDIT_ON;
  return edit ? { query, view, edit } : { query, view };
}

export function toUrlValues(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  state: UrlState,
  prefix = "",
): UrlValues {
  const params = encodeQuery(def, state.query);
  if (state.view !== "grid") {
    params.set(VIEW_KEY.name, state.view);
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
): string {
  return toQueryString(capabilities, toUrlValues(def, capabilities, state));
}

export function readStoreState(query: QueryStore): UrlState {
  const state = { query: query.getQuery(), view: query.getView() };
  return query.getEdit() ? { ...state, edit: true } : state;
}

// What a saved view holds: the query and the view, never Edit mode.
export function encodeView(query: QueryStore): string {
  return encodeUrlState(query.def, query.capabilities, {
    query: query.getQuery(),
    view: query.getView(),
  });
}

export function encodeStore(query: QueryStore): string {
  return encodeUrlState(query.def, query.capabilities, readStoreState(query));
}
