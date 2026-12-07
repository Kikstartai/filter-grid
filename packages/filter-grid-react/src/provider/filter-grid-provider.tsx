"use client";

import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";

import {
  createCountStore,
  createFacetStore,
  createRowStore,
  createLabelStore,
  createRefusalStore,
  createQueryStore,
  createGridSource,
  createStore,
  createTotalStore,
  DEFAULT_EDIT_LIMIT,
  DEFAULT_PAGE_SIZE,
  hasRequiredFilters,
  withRequiredFilters,
  type QueryCompletion,
  isScopeEmpty,
  resolveTimeZone,
  listGridEditableFields,
  isMoveCursorStale,
  planRowMove,
  readRowKey,
  withScope,
  type BoardStore,
  type DataSource,
  type GridFunctions,
  type GridRow,
  type PageResult,
  type QueryScope,
  type ViewPersistence,
  type BaseGridDef,
} from "@kikstart/filter-grid";
import { createMemorySource } from "@kikstart/filter-grid/memory";

import {
  createColumnStore,
  createLocalStoragePersistence,
  type ColumnPersistence,
} from "@kikstart/filter-grid";
import { FormatProvider, type PartialMessages } from "../ui/messages.tsx";
import { createSavedViewStore } from "@kikstart/filter-grid";
import { createBrowserUrl } from "@kikstart/filter-grid";
import {
  FilterGridContext,
  type FilterGridActions,
  type FilterGridContextValue,
  type FilterGridState,
  type SelectionState,
} from "./filter-grid-context.tsx";
import {
  createSavedViewActions,
  restoreSavedViews,
} from "./saved-view-actions.ts";
import {
  normalizeQueryString,
  readUrlState,
  toUrlValues,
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
  editable?: string[];
  editLimit?: number;
  timeZone?: string;
  urlPrefix?: string;
  queryString?: string;
  initialPage?: PageResult;
  columnPersistence?: ColumnPersistence;
  viewPersistence?: ViewPersistence;
  messages?: PartialMessages;
  locale?: string;
  currency?: string;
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

function ignoreFailure(): void {
  return;
}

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
  const initial = readUrlState(def, source.capabilities, queryString);
  const query = createQueryStore(
    def,
    source.capabilities,
    initial.query,
    initial.layout,
    initial.edit,
    completeRequired(props, source),
    editable.length > 0,
  );
  const persistence =
    props.columnPersistence ??
    createLocalStoragePersistence(`filter-grid:${def.id}:columns`);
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
  return {
    board,
    refusal: createRefusalStore(query, rows, board),
    query,
    rows,
    count: createCountStore(query, source, after),
    total: createTotalStore(query, source, after),
    facet: createFacetStore(query, source, after),
    label: createLabelStore(query, source),
    columns,
    views,
    selection: createStore<SelectionState>({
      ids: [],
      allMatching: false,
      key: 0,
    }),
  };
}

function createGridActions(
  state: FilterGridState,
  source: DataSource,
  def: BaseGridDef,
): FilterGridActions {
  const { query, rows, count, total, facet, label, columns, views, selection } =
    state;
  // Moves are saved one after another, and a failed one reloads the rows: undoing it by hand could not know what a later move or a new query had already changed.
  let saving: Promise<unknown> = Promise.resolve();
  return {
    ...createSavedViewActions(query, columns, views),
    dispatch: query.dispatch,
    loadMore: rows.loadMore,
    requestExact: count.requestExact,
    setLayout: query.setLayout,
    setEdit: query.setEdit,
    rememberLabel: label.remember,
    loadOptions: (field, text, signal) =>
      source.fetchOptions(field, { query: text }, signal),
    moveRow: async (board, move) => {
      const updated = await board.move(move);
      rows.patchRow(move.id, updated);
      facet.reload();
      count.reload();
      total.reload();
      return updated;
    },
    fetchExport: (fields) =>
      source.fetchExport(
        query.getQuery(),
        { columns: fields },
        new AbortController().signal,
      ),
    clearSelection: () =>
      selection.set({
        ids: [],
        allMatching: false,
        key: selection.get().key + 1,
      }),
    reorderRow: async (move) => {
      const moved = rows
        .getState()
        .rows.find((row) => readRowKey(def, row) === move.id);
      if (!moved) {
        return;
      }
      rows.removeRow(move.id);
      rows.insertRow(move.index, moved);
      // Each move is planned once the one before it is saved, from the ranks that save patched in.
      const saved = saving.then(async () =>
        source.reorderRow(
          await planRowMove(def, source, rows.getState(), move),
        ),
      );
      saving = saved.catch(ignoreFailure);
      try {
        const changed = await saved;
        if (isMoveCursorStale(def, rows.getState(), changed, move.id)) {
          rows.reload();
          return;
        }
        rows.patchRows(
          new Map(changed.map((row) => [readRowKey(def, row), row])),
        );
      } catch (error) {
        rows.reload();
        throw error;
      }
    },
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
  const [sync] = useState(() => createUrlSync(value.state.query, write));
  return { value, sync };
}

function useSavedViewsRestore({ value }: GridSession): void {
  const { columns, views, query } = value.state;

  useEffect(() => {
    restoreSavedViews(query, columns, views).catch(ignoreFailure);
  }, [query, columns, views]);
}

export function FilterGridProvider(props: FilterGridProviderProps) {
  const prefix = props.urlPrefix ?? "";
  const [timeZone] = useState(() => resolveTimeZone(props.timeZone));
  const source = useScopedSource(props, timeZone);
  const { capabilities } = source;
  const [def] = useState(() => props.def);
  const [url] = useState(() => createBrowserUrl(capabilities, prefix));
  const [serverQueryString] = useState(() =>
    normalizeQueryString(capabilities, props.queryString ?? "", prefix),
  );
  const session = useGridSession(
    props,
    source,
    serverQueryString,
    (state, history) => {
      url.write(toUrlValues(def, capabilities, state, prefix), history);
    },
  );

  // A layout effect runs before any child's effect, so a child that acts on mount finds the real address in the store, not the server's.
  useLayoutEffect(() => {
    const { sync } = session;
    sync.navigate(url.read());
    const stopSync = sync.start();
    const stopUrl = url.subscribe(() => sync.navigate(url.read()));
    return () => {
      stopUrl();
      stopSync();
    };
  }, [session, url]);
  useSavedViewsRestore(session);

  return (
    <FilterGridContext value={session.value}>
      <FormatProvider
        messages={props.messages}
        locale={props.locale}
        currency={props.currency}
        timeZone={timeZone}
      >
        {props.children}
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
    session.sync.navigate(queryString);
  }, [session.sync, queryString]);
  useSavedViewsRestore(session);

  return (
    <FilterGridContext value={session.value}>
      <FormatProvider
        messages={props.messages}
        locale={props.locale}
        currency={props.currency}
        timeZone={timeZone}
      >
        {props.children}
      </FormatProvider>
    </FilterGridContext>
  );
}
