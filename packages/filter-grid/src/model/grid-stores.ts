import type { BoardMove, BoardStore } from "./board.ts";
import {
  createColumnStore,
  createLocalStoragePersistence,
  type ColumnPersistence,
  type ColumnStore,
} from "./column-state.ts";
import {
  createGridSource,
  type DataSource,
  type GridFunctions,
  type PageResult,
} from "./data-source.ts";
import { DEFAULT_EDIT_LIMIT, listGridEditableFields } from "./edits.ts";
import type { BaseGridDef, FieldOption, GridRow } from "./grid-def.ts";
import { hasRequiredFilters, withRequiredFilters } from "./grid-filters.ts";
import type { GroupStore } from "./groups.ts";
import { createLabelStore, type LabelStore } from "./label-store.ts";
import { createOpenRowStore, type OpenRowStore } from "./open-row.ts";
import {
  createPanelStore,
  type PanelPersistence,
  type PanelStore,
} from "./panel-state.ts";
import { PERSISTED_LAYOUT } from "./persisted-layout.ts";
import type { QueryAction } from "./query-actions.ts";
import {
  createQueryStore,
  normalizeLayout,
  type GridLayout,
  type HistoryWrite,
  type QueryCompletion,
  type QueryStore,
} from "./query-store.ts";
import { createRefusalStore, type RefusalStore } from "./refusal.ts";
import type { RowMove } from "./reorder.ts";
import { createRowChangeActions } from "./row-changes.ts";
import { createMoveQueue, reorderHeldRow } from "./row-move.ts";
import {
  createRowPanelStore,
  type RowPanelPersistence,
  type RowPanelSize,
  type RowPanelStore,
} from "./row-panel-state.ts";
import {
  createRowStore,
  DEFAULT_PAGE_SIZE,
  patchSavedRows,
  type RowStore,
} from "./row-store.ts";
import {
  createSavedViewActions,
  type SavedViewActions,
} from "./saved-view-actions.ts";
import {
  createSavedViewStore,
  type SavedViewStore,
} from "./saved-view-store.ts";
import type { ViewPersistence } from "./saved-views.ts";
import { isScopeEmpty, withScope, type QueryScope } from "./scope.ts";
import { createSelectionStore, type SelectionStore } from "./selection.ts";
import { createStore, type Store } from "./store.ts";
import {
  createSummaryStores,
  reloadSummaries,
  type CountStore,
  type TotalStore,
} from "./summary-stores.ts";
import { normalizeQueryString, readUrlState } from "./url-state.ts";
import {
  createBoardSlot,
  createGroupSlot,
  type ViewSlot,
} from "./view-slot.ts";

export interface GridState {
  query: QueryStore;
  rows: RowStore;
  count: CountStore;
  total: TotalStore;
  invalidate: () => void;
  label: LabelStore;
  columns: ColumnStore;
  floors: Store<Record<string, number>>;
  views: SavedViewStore;
  selection: SelectionStore;
  board: ViewSlot<BoardStore>;
  groups: ViewSlot<GroupStore>;
  refusal: RefusalStore;
  sidebar: PanelStore;
  rowPanel: RowPanelStore;
  openRow: OpenRowStore;
}

export interface GridActions extends SavedViewActions {
  dispatch: (action: QueryAction) => void;
  loadMore: () => void;
  retryMore: () => void;
  setLayout: (layout: GridLayout, historyWrite?: HistoryWrite) => void;
  endSearchRun: () => void;
  setEdit: (edit: boolean) => void;
  rememberLabel: (field: string, value: string, label: string) => void;
  loadOptions: (
    field: string,
    text: string,
    signal: AbortSignal,
  ) => Promise<FieldOption[]>;
  moveRow: (board: BoardStore, move: BoardMove) => Promise<GridRow>;
  fetchExport: (columns: string[], fileName: string) => Promise<void>;
  clearSelection: () => void;
  reorderRow: (move: RowMove) => Promise<void>;
  refresh: () => void;
  patchRows: (rows: GridRow[]) => void;
  removeRows: (keys: string[]) => void;
}

export interface GridMeta {
  def: BaseGridDef;
  source: DataSource;
  scope: QueryScope | null;
  // The memory source checks the same fields, but a server grid edits only when it can save too.
  editable: string[];
  editLimit: number;
  urlPrefix: string;
}

export interface GridStores {
  state: GridState;
  actions: GridActions;
  meta: GridMeta;
}

export interface GridStoresOptions {
  queryString: string;
  timeZone: string;
  holdsAllRows?: boolean;
  scope?: QueryScope;
  pageSize?: number;
  initialPage?: PageResult;
  defaultLayout?: GridLayout;
  editable?: string[];
  editLimit?: number;
  transitions?: [string, string][];
  urlPrefix?: string;
  columnPersistence?: ColumnPersistence;
  viewPersistence?: ViewPersistence;
  sidebarPersistence?: PanelPersistence;
  rowPanelPersistence?: RowPanelPersistence;
}

export type SourceGridStoresOptions = Omit<
  GridStoresOptions,
  "timeZone" | "holdsAllRows"
>;

function completeRequired(
  def: BaseGridDef,
  source: DataSource,
): QueryCompletion | undefined {
  if (!hasRequiredFilters(def)) {
    return undefined;
  }
  return (query) => withRequiredFilters(def, query, source.capabilities);
}

function createState(
  def: BaseGridDef,
  source: DataSource,
  options: SourceGridStoresOptions,
  editable: string[],
): GridState {
  const defaultLayout = normalizeLayout(options.defaultLayout);
  const initial = readUrlState(
    def,
    source.capabilities,
    normalizeQueryString(
      source.capabilities,
      options.queryString,
      options.urlPrefix ?? "",
    ),
    defaultLayout,
  );
  const query = createQueryStore(
    def,
    source.capabilities,
    initial.query,
    initial.layout,
    initial.edit,
    completeRequired(def, source),
    editable.length > 0,
    defaultLayout,
    initial.row,
  );
  const { layoutStorageKey } = PERSISTED_LAYOUT;
  const persistence =
    options.columnPersistence ??
    createLocalStoragePersistence(layoutStorageKey(def.id, "columns"));
  const columns = createColumnStore(def.fields, persistence);
  const views = createSavedViewStore(
    def.fields,
    options.viewPersistence ??
      createLocalStoragePersistence(`filter-grid:${def.id}:views`),
  );
  const rows = createRowStore(
    query,
    source,
    options.pageSize ?? DEFAULT_PAGE_SIZE,
    options.initialPage,
  );
  // Only a server grid's summaries ride on the first page: in memory there is nothing to contend for, and waiting would only make them arrive late.
  const summaries = createSummaryStores(
    query,
    source,
    source.capabilities.holdsAllRows ? null : rows,
  );
  const board = createBoardSlot(def, source, query, options.transitions);
  const rowPanel = createRowPanelStore(
    options.rowPanelPersistence ??
      createLocalStoragePersistence<RowPanelSize>(
        layoutStorageKey(def.id, "row-panel"),
      ),
  );
  return {
    board,
    groups: createGroupSlot(def, source, query),
    refusal: createRefusalStore(query, rows, board),
    query,
    rows,
    ...summaries,
    label: createLabelStore(query, source),
    columns,
    floors: createStore<Record<string, number>>({}),
    views,
    selection: createSelectionStore(),
    sidebar: createPanelStore(
      options.sidebarPersistence ??
        createLocalStoragePersistence<boolean>(
          layoutStorageKey(def.id, "sidebar"),
        ),
    ),
    rowPanel,
    openRow: createOpenRowStore(query, rows, source, rowPanel),
  };
}

function createActions(
  state: GridState,
  source: DataSource,
  def: BaseGridDef,
): GridActions {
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

export function createSourceGridStores(
  def: BaseGridDef,
  source: DataSource,
  options: SourceGridStoresOptions,
): GridStores {
  const { scope } = options;
  const editable = listGridEditableFields(
    def,
    options.editable ?? [],
    source.features,
  );
  const state = createState(def, source, options, editable);
  return {
    state,
    actions: createActions(state, source, def),
    meta: {
      def,
      source,
      scope: scope && !isScopeEmpty(scope) ? scope : null,
      editable,
      editLimit: options.editLimit ?? DEFAULT_EDIT_LIMIT,
      urlPrefix: options.urlPrefix ?? "",
    },
  };
}

export function createGridStores(
  def: BaseGridDef,
  functions: GridFunctions,
  options: GridStoresOptions,
): GridStores {
  const source = createGridSource(def, functions, {
    holdsAllRows: options.holdsAllRows,
    timeZone: options.timeZone,
  });
  return createSourceGridStores(
    def,
    withScope(source, options.scope ?? {}),
    options,
  );
}
