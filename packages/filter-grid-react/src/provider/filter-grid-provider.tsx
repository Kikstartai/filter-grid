"use client";

import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";

import {
  createCountStore,
  createRowStore,
  createLabelStore,
  createRefusalStore,
  createSelectionStore,
  createQueryStore,
  createGridSource,
  createStore,
  createTotalStore,
  DEFAULT_EDIT_LIMIT,
  DEFAULT_PAGE_SIZE,
  hasRequiredFilters,
  withRequiredFilters,
  isScopeEmpty,
  resolveTimeZone,
  listGridEditableFields,
  createMoveQueue,
  createRowChangeActions,
  patchSavedRows,
  reloadSummaries,
  reorderHeldRow,
  withScope,
  type QueryCompletion,
  type BoardStore,
  type DataSource,
  type GroupStore,
  type GridFunctions,
  type GridRow,
  type PageResult,
  type QueryScope,
  type BaseGridDef,
  type GridDisplay,
  type GridStatePatch,
  type GridStorage,
  type GridUrl,
  type StorageSync,
  createGridStateHandle,
  createLocalGridStorage,
  createStorageSync,
  encodeStore,
  listUserCapabilities,
  normalizeGridLayout,
  type GridLayout,
  normalizeGridState,
  normalizeSavedViews,
  resolveGridLayout,
  resolveUrlState,
  getDisplayUrlName,
  getEditUrlParam,
  EDIT_DISPLAY,
  GRID_DISPLAYS,
  listUrlNames,
  isBoardOrderFixed,
  PERSISTED_LAYOUT,
  type LayoutPart,
  type LayoutUrl,
} from "@kikstart/filter-grid";
import type { PartialMessages } from "@kikstart/filter-grid/messages";
import { createMemorySource } from "@kikstart/filter-grid/memory";

import {
  createColumnStore,
  createOpenRowStore,
  createPanelStore,
  createRowPanelStore,
} from "@kikstart/filter-grid";
import { FormatProvider } from "../ui/messages.tsx";
import { GridLinkProvider, type GridLink } from "../ui/grid-link.tsx";
import { createLayoutPlan, LayoutScript } from "../ui/layout-script.tsx";
import { createSavedViewStore } from "@kikstart/filter-grid";
import { createBrowserUrl } from "@kikstart/filter-grid";
import {
  FilterGridContext,
  type FilterGridActions,
  type FilterGridContextValue,
  type FilterGridMeta,
  type FilterGridState,
} from "./filter-grid-context.tsx";
import {
  createSavedViewActions,
  matchAppliedView,
} from "./saved-view-actions.ts";
import { ignoreFailure } from "../ui/ignore-failure.ts";
import { normalizeDisplay } from "@kikstart/filter-grid";
import { createUrlSync, type UrlSync } from "@kikstart/filter-grid";

interface GridProviderProps {
  def: BaseGridDef;
  scope?: QueryScope;
  pageSize?: number;
  defaultDisplay?: GridDisplay;
  editable?: string[];
  editLimit?: number;
  timeZone?: string;
  urlPrefix?: string;
  initialState?: GridStatePatch;
  initialPage?: PageResult;
  url?: GridUrl;
  storage?: GridStorage;
  messages?: PartialMessages;
  link?: GridLink;
  locale?: string;
  currency?: string;
  nonce?: string;
  children: ReactNode;
}

export interface ClientGridProps extends GridProviderProps {
  rows: GridRow[] | Promise<GridRow[]>;
  server?: never;
}

export interface ServerGridProps extends GridProviderProps {
  server: GridFunctions;
  rows?: never;
}

export type FilterGridProviderProps = ClientGridProps | ServerGridProps;

function completeRequired(
  props: FilterGridProviderProps,
  source: DataSource,
): QueryCompletion | undefined {
  if (!hasRequiredFilters(props.def)) {
    return undefined;
  }
  return (query) => withRequiredFilters(props.def, query, source.capabilities);
}

interface GridStores {
  state: FilterGridState;
  storage: StorageSync;
}

function createGridStores(
  props: FilterGridProviderProps,
  source: DataSource,
  editable: string[],
  layout: GridLayout,
): GridStores {
  const { def } = props;
  const { capabilities } = source;
  const defaultDisplay = normalizeDisplay(props.defaultDisplay);
  const initial = resolveUrlState(
    def,
    capabilities,
    props.initialState?.query ?? {},
    defaultDisplay,
  );
  const query = createQueryStore(
    def,
    capabilities,
    initial.query,
    initial.display,
    initial.edit,
    completeRequired(props, source),
    editable.length > 0,
    defaultDisplay,
    initial.row,
  );
  const columns = createColumnStore(def.fields, layout.columns);
  const views = createSavedViewStore();
  const sidebar = createPanelStore(layout.sidebar);
  const rowPanel = createRowPanelStore(layout.rowPanel);
  const storage = createStorageSync(
    props.storage ?? createLocalGridStorage(def),
    { columns, sidebar, rowPanel, views },
    (stored) => {
      const value = (stored ?? {}) as Record<string, unknown>;
      return {
        layout: normalizeGridLayout(def.fields, value.layout),
        views: normalizeSavedViews(value.views, (saved) =>
          normalizeGridState(def, listUserCapabilities(def), saved),
        ),
      };
    },
  );
  const rows = createRowStore(
    query,
    source,
    props.pageSize ?? DEFAULT_PAGE_SIZE,
    props.initialPage,
  );
  // Only a server grid's summaries wait for the rows: in memory there is nothing to contend for, and waiting would only make them arrive late.
  const after = capabilities.holdsAllRows ? undefined : rows.settled;
  const board = createStore<BoardStore | null>(null);
  return {
    storage,
    state: {
      board,
      groups: createStore<GroupStore | null>(null),
      refusal: createRefusalStore(query, rows, board),
      query,
      rows,
      count: createCountStore(query, source, after),
      total: createTotalStore(query, source, after),
      label: createLabelStore(query, source),
      columns,
      floors: createStore<Record<string, number>>({}),
      views,
      selection: createSelectionStore(),
      sidebar,
      rowPanel,
      openRow: createOpenRowStore(query, rows, source, rowPanel),
    },
  };
}

function resolveInitialLayout(props: FilterGridProviderProps) {
  const { fields } = props.def;
  return resolveGridLayout(
    fields,
    normalizeGridLayout(fields, props.initialState?.layout),
  );
}

function createGridActions(
  state: FilterGridState,
  source: DataSource,
  def: BaseGridDef,
  meta: Pick<FilterGridMeta, "gridState">,
  storage: StorageSync,
): FilterGridActions {
  const { query, rows, label, columns, views, selection } = state;
  const queue = createMoveQueue();
  return {
    ...createSavedViewActions(
      query,
      columns,
      views,
      meta.gridState,
      storage.ready,
    ),
    ...createRowChangeActions(def, source, state),
    dispatch: query.dispatch,
    loadMore: rows.loadMore,
    retryMore: rows.retry,
    setDisplay: query.setDisplay,
    endSearchRun: query.endSearchRun,
    setEdit: query.setEdit,
    rememberLabel: label.remember,
    loadOptions: (field, text, signal) =>
      source.fetchOptions(field, { query: text }, signal),
    moveRow: async (board, move) => {
      const updated = await board.move(move);
      patchSavedRows(def, source, rows, [updated]);
      reloadSummaries(state);
      return updated;
    },
    fetchExport: (columns, fileName) =>
      source.fetchExport(
        query.getQuery(),
        { columns, fileName },
        new AbortController().signal,
      ),
    clearSelection: selection.clear,
    reorderRow: (move) => reorderHeldRow(def, source, rows, queue, move),
  };
}

interface GridSession {
  value: FilterGridContextValue;
  storage: StorageSync;
  sync: UrlSync;
}

export function createGridSession(
  props: FilterGridProviderProps,
  source: DataSource,
  url: GridUrl,
): GridSession {
  const { def, scope } = props;
  const editable = listGridEditableFields(
    def,
    props.editable ?? [],
    source.features,
  );
  const layout = resolveInitialLayout(props);
  const { state, storage } = createGridStores(props, source, editable, layout);
  const meta: FilterGridMeta = {
    def,
    source,
    scope: scope && !isScopeEmpty(scope) ? scope : null,
    editable,
    editLimit: props.editLimit ?? DEFAULT_EDIT_LIMIT,
    urlPrefix: props.urlPrefix ?? "",
    initialLayout: layout,
    gridState: createGridStateHandle(state),
  };
  return {
    value: {
      state,
      actions: createGridActions(state, source, def, meta, storage),
      meta,
    },
    storage,
    sync: createUrlSync(
      state.query,
      url,
      props.initialState?.query ? encodeStore(state.query) : "",
    ),
  };
}

function createSource(
  props: FilterGridProviderProps,
  timeZone: string,
): DataSource {
  if (props.server) {
    return createGridSource(props.def, props.server, {
      timeZone,
    });
  }
  const functions = createMemorySource(props.def, props.rows, {
    editable: props.editable,
    editLimit: props.editLimit,
  });
  return createGridSource(props.def, functions, {
    holdsAllRows: true,
    timeZone,
  });
}

// The rows, the functions and the scope are read once, like the def: a grid whose data or scope changes is a new grid, remounted under a key.
function useScopedSource(
  props: FilterGridProviderProps,
  timeZone: string,
): DataSource {
  const [source] = useState(() =>
    withScope(createSource(props, timeZone), props.scope ?? {}),
  );
  return source;
}

// A navigation that moves the query lands on another entry, so the applied view follows it.
function navigateSession(session: GridSession, queryString: string) {
  if (session.sync.navigate(queryString)) {
    const { query, columns, views } = session.value.state;
    matchAppliedView(query, columns, views, session.storage.ready).catch(
      ignoreFailure,
    );
  }
}

function useGridUrl(props: FilterGridProviderProps, source: DataSource) {
  const [url] = useState(
    () =>
      props.url ?? createBrowserUrl(source.capabilities, props.urlPrefix ?? ""),
  );
  return url;
}

function useUrlSession(session: GridSession, url: GridUrl): void {
  const { id } = session.value.meta.def;
  // A layout effect runs before any child's effect, so a child that acts on mount finds the real address in the store, not the server's.
  useLayoutEffect(() => {
    session.sync.navigate(url.read());
    PERSISTED_LAYOUT.clearPendingLayout(id);
    const stopSync = session.sync.start();
    const stopUrl = url.subscribe(() => navigateSession(session, url.read()));
    return () => {
      stopUrl();
      stopSync();
    };
  }, [session, url, id]);
}

function useSavedViewsRestore({ value, storage }: GridSession): void {
  const { columns, views, query } = value.state;
  useEffect(() => {
    matchAppliedView(query, columns, views, storage.ready).catch(ignoreFailure);
  }, [storage, query, columns, views]);
}

// A grid given its own `url` adapter has an address the script cannot read, so it reads none.
function createLayoutUrl(
  props: FilterGridProviderProps,
  { value }: GridSession,
): LayoutUrl | null {
  if (props.url) {
    return null;
  }
  const { def, source, urlPrefix } = value.meta;
  const { query } = value.state;
  return {
    displayName: getDisplayUrlName(urlPrefix),
    defaultDisplay: query.defaultDisplay,
    renderedDisplay: query.getDisplay(),
    displays: GRID_DISPLAYS,
    emptyDisplay: props.initialState?.query
      ? query.getDisplay()
      : query.defaultDisplay,
    editParam: getEditUrlParam(urlPrefix),
    editDisplay: EDIT_DISPLAY,
    names: listUrlNames(source.capabilities, urlPrefix),
    fixedBoardOrder: isBoardOrderFixed(def, query.getQuery(), source),
  };
}

// The script reads only the default local storage: an application's own storage passes its layout as `initialState.layout`.
function listLayoutParts(props: FilterGridProviderProps): LayoutPart[] {
  return props.storage ? [] : ["columns", "sidebar", "row-panel"];
}

export function FilterGridProvider(props: FilterGridProviderProps) {
  const [timeZone] = useState(() => resolveTimeZone(props.timeZone));
  const source = useScopedSource(props, timeZone);
  const url = useGridUrl(props, source);
  const [session] = useState(() => createGridSession(props, source, url));
  useUrlSession(session, url);
  useSavedViewsRestore(session);

  return (
    <FilterGridContext value={session.value}>
      <FormatProvider
        messages={props.messages}
        locale={props.locale}
        currency={props.currency}
        timeZone={timeZone}
      >
        <GridLinkProvider link={props.link}>
          <LayoutScript
            plan={createLayoutPlan(
              props.def,
              listLayoutParts(props),
              createLayoutUrl(props, session),
            )}
            nonce={props.nonce}
          />
          {props.children}
        </GridLinkProvider>
      </FormatProvider>
    </FilterGridContext>
  );
}
