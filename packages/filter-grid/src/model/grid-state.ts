import type { DataSourceCapabilities } from "./capabilities.ts";
import {
  normalizeColumns,
  resolveSavedColumns,
  type ColumnStore,
  type LayoutField,
} from "./column-state.ts";
import type { BaseGridDef } from "./grid-def.ts";
import { listUserCapabilities } from "./literal-filters.ts";
import { normalizeSidebarOpen, type PanelStore } from "./panel-state.ts";
import { defaultQuery } from "./query-actions.ts";
import type { QueryState } from "./query-state.ts";
import {
  normalizeQuery,
  type HistoryWrite,
  type QueryStore,
} from "./query-store.ts";
import {
  DEFAULT_ROW_PANEL_SIZE,
  normalizeRowPanelSize,
  type RowPanelSize,
  type RowPanelStore,
} from "./row-panel-state.ts";
import type { ColumnState, ViewSnapshot } from "./saved-views.ts";
import {
  encodeUrlState,
  encodeViewState,
  getViewTypeUrlName,
  normalizeQueryString,
  readUrlState,
  type UrlState,
} from "./url-state.ts";
import type { GridViewType } from "./view-types.ts";

export interface GridQuery extends QueryState {
  viewType: GridViewType;
  edit: boolean;
  row: string | null;
}

export interface GridLayout {
  columns: ColumnState[];
  sidebar: boolean | null;
  rowPanel: RowPanelSize;
}

export interface GridState {
  query: GridQuery;
  layout: GridLayout;
}

export interface GridStatePatch {
  query?: Partial<GridQuery>;
  layout?: Partial<GridLayout>;
}

export interface GridStateHandle {
  getState: () => GridState;
  setState: (patch: GridStatePatch, history?: HistoryWrite) => void;
  subscribe: (listener: () => void) => () => void;
}

export interface GridStateStores {
  query: QueryStore;
  columns: ColumnStore;
  sidebar: PanelStore;
  rowPanel: RowPanelStore;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function toUrlState({
  viewType,
  edit,
  row,
  ...query
}: GridQuery): UrlState {
  return { query, viewType, edit, row };
}

export function toGridQuery({
  query,
  viewType,
  edit,
  row,
}: UrlState): GridQuery {
  return { ...query, viewType, edit, row };
}

export function readStoreQuery(query: QueryStore): GridQuery {
  return {
    ...query.getQuery(),
    viewType: query.getViewType(),
    edit: query.getEdit(),
    row: query.getOpenRow(),
  };
}

function pickQuery(def: BaseGridDef, patch: Partial<GridQuery>): QueryState {
  const base = defaultQuery(def);
  return {
    filters: patch.filters ?? base.filters,
    combine: patch.combine ?? base.combine,
    search: patch.search === undefined ? base.search : patch.search,
    sort: patch.sort ?? base.sort,
    group: patch.group ?? base.group,
    cursor: patch.cursor === undefined ? base.cursor : patch.cursor,
  };
}

// A partial query is read back through the URL's rules, so it is normalized exactly as an address is: a key the source does not offer is dropped, and a query the def cannot hold falls back to the default.
export function resolveUrlState(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  patch: Partial<GridQuery>,
  defaultViewType: GridViewType,
): UrlState {
  const everything = listUserCapabilities(def);
  const queryString = encodeUrlState(
    def,
    everything,
    {
      query: normalizeQuery(def, everything, pickQuery(def, patch)),
      viewType: patch.viewType ?? defaultViewType,
      edit: patch.edit ?? false,
      row: patch.row ?? null,
    },
    defaultViewType,
  );
  // An edit link that names no view type opens the one Edit mode runs on, so a view given with Edit mode is named even when it is the default.
  const named =
    patch.viewType === undefined
      ? ""
      : `&${getViewTypeUrlName("")}=${patch.viewType}`;
  return readUrlState(
    def,
    capabilities,
    normalizeQueryString(capabilities, `${queryString}${named}`, ""),
    defaultViewType,
  );
}

export function readGridQuery(
  def: BaseGridDef,
  queryString: string,
  prefix = "",
): Partial<GridQuery> {
  const capabilities = listUserCapabilities(def);
  const own = normalizeQueryString(capabilities, queryString, prefix);
  const { viewType, ...rest } = toGridQuery(
    readUrlState(def, capabilities, own),
  );
  // Only a view type the def offers is named, so any other leaves the provider's default.
  return new URLSearchParams(own).get(getViewTypeUrlName("")) === viewType
    ? { ...rest, viewType }
    : rest;
}

export function normalizeGridLayout(
  fields: LayoutField[],
  stored: unknown,
): Partial<GridLayout> {
  const value = isRecord(stored) ? stored : {};
  const columns = normalizeColumns(fields, value.columns);
  const sidebar = normalizeSidebarOpen(value.sidebar);
  const rowPanel = normalizeRowPanelSize(value.rowPanel);
  return {
    ...(columns ? { columns } : {}),
    ...(sidebar === null ? {} : { sidebar }),
    ...(rowPanel ? { rowPanel } : {}),
  };
}

export function resolveGridLayout(
  fields: LayoutField[],
  patch: Partial<GridLayout> = {},
): GridLayout {
  return {
    columns: resolveSavedColumns(fields, patch.columns),
    sidebar: patch.sidebar ?? null,
    rowPanel: patch.rowPanel ?? DEFAULT_ROW_PANEL_SIZE,
  };
}

export function readStoreLayout(
  stores: Omit<GridStateStores, "query">,
): GridLayout {
  const { width, expanded } = stores.rowPanel.get();
  return {
    columns: stores.columns.getColumns(),
    sidebar: stores.sidebar.getOpen(),
    rowPanel: { width, expanded },
  };
}

export function applyGridLayout(
  stores: Omit<GridStateStores, "query">,
  layout: Partial<GridLayout>,
): void {
  if (layout.columns) {
    stores.columns.setColumns(layout.columns);
  }
  if (layout.sidebar !== undefined) {
    stores.sidebar.setOpen(layout.sidebar);
  }
  if (layout.rowPanel) {
    stores.rowPanel.setSize(layout.rowPanel);
  }
}

export function normalizeGridState(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  stored: unknown,
  defaultViewType = capabilities.viewTypes[0],
): GridState | null {
  if (!isRecord(stored)) {
    return null;
  }
  // A view saved before views held a state keeps its query as a query string.
  const given =
    typeof stored.query === "string"
      ? readGridQuery(def, stored.query)
      : stored.query;
  if (!isRecord(given)) {
    return null;
  }
  try {
    const query = toGridQuery(
      resolveUrlState(
        def,
        capabilities,
        given as Partial<GridQuery>,
        defaultViewType,
      ),
    );
    return {
      query: { ...query, edit: false, row: null },
      layout: resolveGridLayout(
        def.fields,
        normalizeGridLayout(def.fields, stored.layout),
      ),
    };
  } catch {
    return null;
  }
}

// Like every query action, a patch that changes what the rows are starts again at the first page.
const VIEW_ONLY_KEYS = new Set(["viewType", "edit", "row", "cursor"]);

export function createGridStateHandle(
  stores: GridStateStores,
): GridStateHandle {
  const { query } = stores;
  const sources = [query, stores.columns, stores.sidebar, stores.rowPanel];
  let last: GridState | null = null;
  let dirty = true;
  for (const source of sources) {
    source.subscribe(() => {
      dirty = true;
    });
  }
  // A store also announces what is not grid state (the row panel mounting), so an equal state keeps its object.
  const getState = (): GridState => {
    if (dirty) {
      dirty = false;
      const next = {
        query: readStoreQuery(query),
        layout: readStoreLayout(stores),
      };
      if (!last || JSON.stringify(last) !== JSON.stringify(next)) {
        last = next;
      }
    }
    return last as GridState;
  };
  return {
    getState,
    setState: (patch, history = "push") => {
      if (patch.query) {
        const current = readStoreQuery(query);
        const moves = Object.keys(patch.query).some(
          (key) => !VIEW_ONLY_KEYS.has(key),
        );
        const next = resolveUrlState(
          query.def,
          query.capabilities,
          {
            ...current,
            ...(moves ? { cursor: null } : {}),
            ...Object.fromEntries(
              Object.entries(patch.query).filter(
                ([, value]) => value !== undefined,
              ),
            ),
          },
          query.defaultViewType,
        );
        query.replace(next.query, next.viewType, history, next.edit, next.row);
      }
      if (patch.layout) {
        applyGridLayout(stores, {
          ...patch.layout,
          ...(patch.layout.columns
            ? {
                columns: resolveSavedColumns(
                  query.def.fields,
                  patch.layout.columns,
                ),
              }
            : {}),
        });
      }
    },
    subscribe: (listener) => {
      const stops = sources.map((source) => source.subscribe(listener));
      return () => stops.forEach((unsubscribe) => unsubscribe());
    },
  };
}

export function toViewSnapshot(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  state: GridState,
): ViewSnapshot {
  const { query, viewType } = toUrlState(state.query);
  return {
    query: encodeViewState(def, capabilities, query, viewType),
    columns: resolveSavedColumns(def.fields, state.layout.columns),
  };
}
