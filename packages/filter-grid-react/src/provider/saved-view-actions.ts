import {
  addSavedView,
  encodePresetView,
  getMatchingPreset,
  getMatchingView,
  getPresetView,
  getSavedView,
  isSameAppliedView,
  listPresetViews,
  overwriteSavedView,
  removeSavedView,
  renameSavedView,
  validatePresetName,
  validateViewName,
  resolveSavedColumns,
  toUrlState,
  toViewSnapshot,
  type AppliedView,
  type GridState,
  type GridStateHandle,
  type QueryStore,
  type ViewNameProblem,
  type ViewSnapshot,
  type ViewSnapshotReader,
} from "@kikstart/filter-grid";

import type { ColumnStore } from "@kikstart/filter-grid";
import type { SavedViewStore } from "@kikstart/filter-grid";
import type { FilterGridActions } from "./filter-grid-context.tsx";
import { encodeView, readUrlState } from "@kikstart/filter-grid";

export type SavedViewActions = Pick<
  FilterGridActions,
  | "saveView"
  | "applyView"
  | "applyPresetView"
  | "renameView"
  | "deleteView"
  | "saveOverView"
>;

export function readViewSnapshot(
  query: QueryStore,
  columns: ColumnStore,
): ViewSnapshot {
  return { query: encodeView(query), columns: columns.getColumns() };
}

function getMatchingPresetView(query: QueryStore): AppliedView | null {
  const preset = getMatchingPreset(
    query.def,
    query.capabilities,
    encodeView(query),
    query.getDisplay(),
  );
  return preset ? { type: "preset", id: preset.id } : null;
}

function createSnapshotReader(query: QueryStore): ViewSnapshotReader {
  return (state) => toViewSnapshot(query.def, query.capabilities, state);
}

function getMatchingSavedView(
  query: QueryStore,
  columns: ColumnStore,
  views: SavedViewStore,
): AppliedView | null {
  const saved = getMatchingView(
    views.getState().views,
    readViewSnapshot(query, columns),
    createSnapshotReader(query),
  );
  return saved ? { type: "saved", id: saved.id } : null;
}

// Presets are the def's, so one matches at once; the saved views arrive with the storage, and one is matched after that only if no view was applied meanwhile.
export async function matchAppliedView(
  query: QueryStore,
  columns: ColumnStore,
  views: SavedViewStore,
  ready: () => Promise<void>,
): Promise<void> {
  const preset = getMatchingPresetView(query);
  views.setApplied(preset);
  await ready();
  if (preset === null && views.getState().applied === null) {
    views.setApplied(getMatchingSavedView(query, columns, views));
  }
}

// A saved view holds the query without Edit mode or the open row.
function readViewState(gridState: GridStateHandle): GridState {
  const { query, layout } = gridState.getState();
  return { query: { ...query, edit: false, row: null }, layout };
}

function validateName(
  query: QueryStore,
  views: SavedViewStore,
  name: string,
  exceptId: string | null = null,
): ViewNameProblem | null {
  return (
    validateViewName(views.getState().views, name, exceptId) ??
    validatePresetName(listPresetViews(query.def, query.capabilities), name)
  );
}

function applyQueryString(query: QueryStore, queryString: string): void {
  const { query: nextQuery, display: layout } = readUrlState(
    query.def,
    query.capabilities,
    queryString,
  );
  query.replace(nextQuery, layout, "push");
}

function keepApplied(
  applied: AppliedView | null,
  removedId: string,
): AppliedView | null {
  return isSameAppliedView(applied, { type: "saved", id: removedId })
    ? null
    : applied;
}

export function createSavedViewActions(
  query: QueryStore,
  columns: ColumnStore,
  views: SavedViewStore,
  gridState: GridStateHandle,
  ready: () => Promise<void>,
): SavedViewActions {
  return {
    saveView: async (name): Promise<ViewNameProblem | null> => {
      await ready();
      const problem = validateName(query, views, name);
      if (problem) {
        return problem;
      }
      const state = views.getState();
      const next = addSavedView(state.views, name, readViewState(gridState));
      views.setViews(next, { type: "saved", id: next[next.length - 1].id });
      return null;
    },
    applyView: async (id) => {
      await ready();
      const view = getSavedView(views.getState().views, id);
      if (!view || query.getEdit()) {
        return;
      }
      const saved = toUrlState(view.state.query);
      query.replace(saved.query, saved.display, "push");
      columns.setColumns(
        resolveSavedColumns(query.def.fields, view.state.layout.columns),
      );
      views.setApplied({ type: "saved", id });
    },
    applyPresetView: async (id) => {
      const preset = getPresetView(
        listPresetViews(query.def, query.capabilities),
        id,
      );
      if (!preset || query.getEdit()) {
        return;
      }
      applyQueryString(
        query,
        encodePresetView(
          query.def,
          query.capabilities,
          preset,
          query.getDisplay(),
        ),
      );
      views.setApplied({ type: "preset", id });
    },
    renameView: async (id, name): Promise<ViewNameProblem | null> => {
      await ready();
      const problem = validateName(query, views, name, id);
      if (problem) {
        return problem;
      }
      const state = views.getState();
      views.setViews(renameSavedView(state.views, id, name), state.applied);
      return null;
    },
    deleteView: async (id) => {
      await ready();
      const state = views.getState();
      views.setViews(
        removeSavedView(state.views, id),
        keepApplied(state.applied, id),
      );
    },
    saveOverView: async (id) => {
      await ready();
      const state = views.getState();
      views.setViews(
        overwriteSavedView(state.views, id, readViewState(gridState)),
        { type: "saved", id },
      );
    },
  };
}
