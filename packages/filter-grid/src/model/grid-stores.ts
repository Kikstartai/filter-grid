import type { BoardMove, BoardStore } from "./board.ts";
import { createColumnStore, type ColumnStore } from "./column-state.ts";
import {
  createGridSource,
  type DataSource,
  type GridFunctions,
  type PageResult,
} from "./data-source.ts";
import { DEFAULT_EDIT_LIMIT, listGridEditableFields } from "./edits.ts";
import type { BaseGridDef, FieldOption, GridRow } from "./grid-def.ts";
import { hasRequiredFilters, withRequiredFilters } from "./grid-filters.ts";
import {
  createGridStateHandle,
  normalizeGridLayout,
  normalizeGridState,
  resolveGridLayout,
  resolveUrlState,
  type GridLayout,
  type GridStateHandle,
  type GridStatePatch,
} from "./grid-state.ts";
import {
  createLocalGridStorage,
  createStorageSync,
  type GridStorage,
  type StorageSync,
} from "./grid-storage.ts";
import type { GroupStore } from "./groups.ts";
import { createLabelStore, type LabelStore } from "./label-store.ts";
import { listUserCapabilities } from "./literal-filters.ts";
import { createOpenRowStore, type OpenRowStore } from "./open-row.ts";
import { createPanelStore, type PanelStore } from "./panel-state.ts";
import type { QueryAction } from "./query-actions.ts";
import {
  createQueryStore,
  type HistoryWrite,
  type QueryCompletion,
  type QueryStore,
} from "./query-store.ts";
import { createRefusalStore, type RefusalStore } from "./refusal.ts";
import type { RowMove } from "./reorder.ts";
import { createRowChangeActions } from "./row-changes.ts";
import { createMoveQueue, reorderHeldRow } from "./row-move.ts";
import { createRowPanelStore, type RowPanelStore } from "./row-panel-state.ts";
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
import { normalizeSavedViews } from "./saved-views.ts";
import { isScopeEmpty, withScope, type QueryScope } from "./scope.ts";
import { createSelectionStore, type SelectionStore } from "./selection.ts";
import { createStore, type Store } from "./store.ts";
import {
  createSummaryStores,
  reloadSummaries,
  type CountStore,
  type TotalStore,
} from "./summary-stores.ts";
import {
  createBoardSlot,
  createGroupSlot,
  type ViewSlot,
} from "./view-slot.ts";
import { normalizeViewType, type GridViewType } from "./view-types.ts";

export interface GridStoreState {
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
  setViewType: (viewType: GridViewType, historyWrite?: HistoryWrite) => void;
  endSearchRun: () => void;
  setEdit: (edit: boolean) => void;
  rememberLabel: (field: string, value: string, label: string) => void;
  loadOptions: (
    field: string,
    text: string,
    signal: AbortSignal,
  ) => Promise<FieldOption[]>;
  moveRow: (board: BoardStore, move: BoardMove) => Promise<GridRow>;
  exportRows: (columns: string[], fileName: string) => Promise<void>;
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
  initialLayout: GridLayout;
  gridState: GridStateHandle;
}

export interface GridStores {
  state: GridStoreState;
  actions: GridActions;
  meta: GridMeta;
  storage: StorageSync;
}

export interface GridStoresOptions {
  timeZone: string;
  holdsAllRows?: boolean;
  scope?: QueryScope;
  pageSize?: number;
  initialPage?: PageResult;
  initialState?: GridStatePatch;
  defaultViewType?: GridViewType;
  editable?: string[];
  editLimit?: number;
  transitions?: [string, string][];
  urlPrefix?: string;
  storage?: GridStorage;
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

function createStorage(
  def: BaseGridDef,
  storage: GridStorage | undefined,
  state: GridStoreState,
): StorageSync {
  const { columns, sidebar, rowPanel, views, query } = state;
  // A stored view may filter on what this source cannot, and is offered as it is; it opens only a view type the grid has.
  const capabilities = {
    ...listUserCapabilities(def),
    viewTypes: query.capabilities.viewTypes,
  };
  return createStorageSync(
    storage ?? createLocalGridStorage(def),
    { columns, sidebar, rowPanel, views },
    (stored) => {
      const value = (stored ?? {}) as Record<string, unknown>;
      return {
        layout: normalizeGridLayout(def.fields, value.layout),
        views: normalizeSavedViews(value.views, (saved) =>
          normalizeGridState(def, capabilities, saved, query.defaultViewType),
        ),
      };
    },
  );
}

function createState(
  def: BaseGridDef,
  source: DataSource,
  options: SourceGridStoresOptions,
  editable: string[],
  layout: GridLayout,
): GridStoreState {
  const { capabilities } = source;
  const defaultViewType = normalizeViewType(
    capabilities,
    options.defaultViewType,
  );
  const initial = resolveUrlState(
    def,
    capabilities,
    options.initialState?.query ?? {},
    defaultViewType,
  );
  const query = createQueryStore(
    def,
    capabilities,
    initial.query,
    initial.viewType,
    initial.edit,
    completeRequired(def, source),
    editable.length > 0,
    defaultViewType,
    initial.row,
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
    capabilities.holdsAllRows ? null : rows,
  );
  const selection = createSelectionStore();
  // Another query or view type loads other rows, so nothing stays selected that the user cannot see.
  let selectedFrom = query.getQuery();
  let selectedIn = query.getViewType();
  query.subscribe(() => {
    if (
      query.getQuery() !== selectedFrom ||
      query.getViewType() !== selectedIn
    ) {
      selectedFrom = query.getQuery();
      selectedIn = query.getViewType();
      selection.clear();
    }
  });
  const board = createBoardSlot(def, source, query, options.transitions);
  const rowPanel = createRowPanelStore(layout.rowPanel);
  return {
    board,
    groups: createGroupSlot(def, source, query),
    refusal: createRefusalStore(query, rows, board),
    query,
    rows,
    ...summaries,
    label: createLabelStore(query, source),
    columns: createColumnStore(def.fields, layout.columns),
    floors: createStore<Record<string, number>>({}),
    views: createSavedViewStore(),
    selection,
    sidebar: createPanelStore(layout.sidebar),
    rowPanel,
    openRow: createOpenRowStore(query, rows, source, rowPanel),
  };
}

function createActions(
  state: GridStoreState,
  source: DataSource,
  def: BaseGridDef,
  gridState: GridStateHandle,
  storage: StorageSync,
): GridActions {
  const { query, rows, label, columns, views, selection } = state;
  const queue = createMoveQueue();
  return {
    ...createSavedViewActions(query, columns, views, gridState, storage.ready),
    ...createRowChangeActions(def, source, state),
    dispatch: query.dispatch,
    loadMore: rows.loadMore,
    retryMore: rows.retry,
    setViewType: query.setViewType,
    endSearchRun: query.endSearchRun,
    setEdit: query.setEdit,
    rememberLabel: label.remember,
    loadOptions: (field, text, signal) =>
      source.getOptions(field, { query: text }, signal),
    moveRow: async (board, move) => {
      const updated = await board.move(move);
      patchSavedRows(def, source, rows, [updated]);
      reloadSummaries(state);
      return updated;
    },
    exportRows: (columns, fileName) =>
      source.export(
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
  const layout = resolveGridLayout(
    def.fields,
    normalizeGridLayout(def.fields, options.initialState?.layout),
  );
  const state = createState(def, source, options, editable, layout);
  const storage = createStorage(def, options.storage, state);
  const gridState = createGridStateHandle(state);
  return {
    state,
    actions: createActions(state, source, def, gridState, storage),
    meta: {
      def,
      source,
      scope: scope && !isScopeEmpty(scope) ? scope : null,
      editable,
      editLimit: options.editLimit ?? DEFAULT_EDIT_LIMIT,
      urlPrefix: options.urlPrefix ?? "",
      initialLayout: layout,
      gridState,
    },
    storage,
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
