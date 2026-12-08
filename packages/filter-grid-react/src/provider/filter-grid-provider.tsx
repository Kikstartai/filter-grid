"use client";

import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";

import {
  createCountStore,
  createFacetStore,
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
  type ViewPersistence,
  type BaseGridDef,
  type GridLayout,
  type LayoutPart,
  type LayoutUrl,
  getLayoutUrlName,
  GRID_LAYOUTS,
  isBoardOrderFixed,
  PERSISTED_LAYOUT,
} from "@kikstart/filter-grid";
import type { PartialMessages } from "@kikstart/filter-grid/messages";
import { createMemorySource } from "@kikstart/filter-grid/memory";

import {
  createColumnStore,
  createLocalStoragePersistence,
  createOpenRowStore,
  createPanelStore,
  createRowPanelStore,
  type ColumnPersistence,
  type PanelPersistence,
  type RowPanelPersistence,
  type RowPanelSize,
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
  type FilterGridState,
} from "./filter-grid-context.tsx";
import {
  createSavedViewActions,
  matchAppliedView,
} from "./saved-view-actions.ts";
import { ignoreFailure } from "../ui/ignore-failure.ts";
import {
  normalizeLayout,
  normalizeQueryString,
  readUrlState,
} from "@kikstart/filter-grid";
import {
  createUrlSync,
  type UrlSync,
  type UrlWriter,
} from "@kikstart/filter-grid";

interface GridProviderProps {
  def: BaseGridDef;
  scope?: QueryScope;
  pageSize?: number;
  defaultLayout?: GridLayout;
  editable?: string[];
  editLimit?: number;
  timeZone?: string;
  urlPrefix?: string;
  queryString?: string;
  initialPage?: PageResult;
  columnPersistence?: ColumnPersistence;
  viewPersistence?: ViewPersistence;
  sidebarPersistence?: PanelPersistence;
  rowPanelPersistence?: RowPanelPersistence;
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

export type StaticFilterGridProviderProps = FilterGridProviderProps & {
  queryString: string;
};

function completeRequired(
  props: FilterGridProviderProps,
  source: DataSource,
): QueryCompletion | undefined {
  if (!hasRequiredFilters(props.def)) {
    return undefined;
  }
  return (query) => withRequiredFilters(props.def, query, source.capabilities);
}

function createGridStores(
  props: FilterGridProviderProps,
  source: DataSource,
  queryString: string,
  editable: string[],
): FilterGridState {
  const { def } = props;
  const defaultLayout = normalizeLayout(props.defaultLayout);
  const initial = readUrlState(
    def,
    source.capabilities,
    queryString,
    defaultLayout,
  );
  const query = createQueryStore(
    def,
    source.capabilities,
    initial.query,
    initial.layout,
    initial.edit,
    completeRequired(props, source),
    editable.length > 0,
    defaultLayout,
    initial.row,
  );
  const { layoutStorageKey } = PERSISTED_LAYOUT;
  const persistence =
    props.columnPersistence ??
    createLocalStoragePersistence(layoutStorageKey(def.id, "columns"));
  const columns = createColumnStore(def.fields, persistence);
  const views = createSavedViewStore(
    def.fields,
    props.viewPersistence ??
      createLocalStoragePersistence(`filter-grid:${def.id}:views`),
  );
  const rows = createRowStore(
    query,
    source,
    props.pageSize ?? DEFAULT_PAGE_SIZE,
    props.initialPage,
  );
  // Only a server grid's summaries wait for the rows: in memory there is nothing to contend for, and waiting would only make them arrive late.
  const after = source.capabilities.holdsAllRows ? undefined : rows.settled;
  const board = createStore<BoardStore | null>(null);
  const rowPanel = createRowPanelStore(
    props.rowPanelPersistence ??
      createLocalStoragePersistence<RowPanelSize>(
        layoutStorageKey(def.id, "row-panel"),
      ),
  );
  return {
    board,
    groups: createStore<GroupStore | null>(null),
    refusal: createRefusalStore(query, rows, board),
    query,
    rows,
    count: createCountStore(query, source, after),
    total: createTotalStore(query, source, after),
    facet: createFacetStore(query, source, after),
    label: createLabelStore(query, source),
    columns,
    floors: createStore<Record<string, number>>({}),
    views,
    selection: createSelectionStore(),
    sidebar: createPanelStore(
      props.sidebarPersistence ??
        createLocalStoragePersistence<boolean>(
          layoutStorageKey(def.id, "sidebar"),
        ),
    ),
    rowPanel,
    openRow: createOpenRowStore(query, rows, source, rowPanel),
  };
}

function createGridActions(
  state: FilterGridState,
  source: DataSource,
  def: BaseGridDef,
): FilterGridActions {
  const { query, rows, label, columns, views, selection } = state;
  const queue = createMoveQueue();
  return {
    ...createSavedViewActions(query, columns, views),
    ...createRowChangeActions(def, source, state),
    dispatch: query.dispatch,
    loadMore: rows.loadMore,
    retryMore: rows.retry,
    setLayout: query.setLayout,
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
    fetchExport: (fields) =>
      source.fetchExport(
        query.getQuery(),
        { columns: fields },
        new AbortController().signal,
      ),
    clearSelection: selection.clear,
    reorderRow: (move) => reorderHeldRow(def, source, rows, queue, move),
  };
}

export function createGridValue(
  props: FilterGridProviderProps,
  source: DataSource,
  queryString: string,
): FilterGridContextValue {
  const { def, scope } = props;
  const editable = listGridEditableFields(
    def,
    props.editable ?? [],
    source.features,
  );
  const state = createGridStores(props, source, queryString, editable);
  return {
    state,
    actions: createGridActions(state, source, def),
    meta: {
      def,
      source,
      scope: scope && !isScopeEmpty(scope) ? scope : null,
      editable,
      editLimit: props.editLimit ?? DEFAULT_EDIT_LIMIT,
      urlPrefix: props.urlPrefix ?? "",
    },
  };
}

interface GridSession {
  value: FilterGridContextValue;
  sync: UrlSync;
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

function useGridSession(
  props: FilterGridProviderProps,
  source: DataSource,
  queryString: string,
  write: UrlWriter,
): GridSession {
  const [value] = useState(() => createGridValue(props, source, queryString));
  const [sync] = useState(() =>
    createUrlSync(value.state.query, write, props.urlPrefix ?? ""),
  );
  return { value, sync };
}

// A navigation that moves the query lands on another entry, so the applied view follows it.
function navigateSession({ sync, value }: GridSession, queryString: string) {
  if (sync.navigate(queryString)) {
    const { query, columns, views } = value.state;
    matchAppliedView(query, columns, views).catch(ignoreFailure);
  }
}

function useSavedViewsRestore({ value }: GridSession): void {
  const { columns, views, query, sidebar, rowPanel } = value.state;

  useEffect(() => {
    matchAppliedView(query, columns, views).catch(ignoreFailure);
    sidebar.restore().catch(ignoreFailure);
    rowPanel.restore().catch(ignoreFailure);
  }, [query, columns, views, sidebar, rowPanel]);
}

// The board's order is judged on the server's query, so the script's guess at whether the board shows Sort only matters until hydration decides on the real one.
function createLayoutUrl(
  props: FilterGridProviderProps,
  { value }: GridSession,
): LayoutUrl {
  const { def, source } = value.meta;
  return {
    layoutName: getLayoutUrlName(props.urlPrefix ?? ""),
    defaultLayout: normalizeLayout(props.defaultLayout),
    renderedLayout: value.state.query.getLayout(),
    layouts: GRID_LAYOUTS,
    fixedBoardOrder: isBoardOrderFixed(
      def,
      value.state.query.getQuery(),
      source,
    ),
  };
}

function listLayoutParts(props: FilterGridProviderProps): LayoutPart[] {
  const local: [LayoutPart, unknown][] = [
    ["columns", props.columnPersistence],
    ["sidebar", props.sidebarPersistence],
    ["row-panel", props.rowPanelPersistence],
  ];
  return local.flatMap(([part, given]) => (given ? [] : [part]));
}

export function FilterGridProvider(props: FilterGridProviderProps) {
  const prefix = props.urlPrefix ?? "";
  const [timeZone] = useState(() => resolveTimeZone(props.timeZone));
  const source = useScopedSource(props, timeZone);
  const { capabilities } = source;
  const [url] = useState(() => createBrowserUrl(capabilities, prefix));
  const [serverQueryString] = useState(() =>
    normalizeQueryString(capabilities, props.queryString ?? "", prefix),
  );
  const session = useGridSession(props, source, serverQueryString, url.write);

  // A layout effect runs before any child's effect, so a child that acts on mount finds the real address in the store, not the server's.
  useLayoutEffect(() => {
    const { sync } = session;
    sync.navigate(url.read());
    PERSISTED_LAYOUT.clearPendingLayout(props.def.id);
    const stopSync = sync.start();
    const stopUrl = url.subscribe(() => navigateSession(session, url.read()));
    return () => {
      stopUrl();
      stopSync();
    };
  }, [session, url, props.def.id]);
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

export function StaticFilterGridProvider(props: StaticFilterGridProviderProps) {
  const [timeZone] = useState(() => resolveTimeZone(props.timeZone));
  const source = useScopedSource(props, timeZone);
  const queryString = normalizeQueryString(
    source.capabilities,
    props.queryString,
    props.urlPrefix ?? "",
  );
  const session = useGridSession(props, source, queryString, ignoreFailure);
  useEffect(() => {
    navigateSession(session, queryString);
  }, [session, queryString]);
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
            plan={createLayoutPlan(props.def, listLayoutParts(props), null)}
            nonce={props.nonce}
          />
          {props.children}
        </GridLinkProvider>
      </FormatProvider>
    </FilterGridContext>
  );
}
