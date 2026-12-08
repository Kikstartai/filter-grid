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
  type AppliedView,
  type QueryStore,
  type UrlSync,
  type ViewNameProblem,
  type ViewSnapshot,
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
    query.getLayout(),
  );
  return preset ? { type: "preset", id: preset.id } : null;
}

function getMatchingSavedView(
  query: QueryStore,
  columns: ColumnStore,
  views: SavedViewStore,
): AppliedView | null {
  const saved = getMatchingView(
    views.getState().views,
    readViewSnapshot(query, columns),
  );
  return saved ? { type: "saved", id: saved.id } : null;
}

function restoreStores(
  columns: ColumnStore,
  views: SavedViewStore,
): Promise<unknown> {
  return Promise.all([columns.restore(), views.restore()]);
}

// Presets are the def's, so they match without waiting on the application's persistence; only a saved view waits for it.
async function resolveAppliedView(
  query: QueryStore,
  columns: ColumnStore,
  views: SavedViewStore,
): Promise<AppliedView | null> {
  const preset = getMatchingPresetView(query);
  if (preset) {
    return preset;
  }
  await restoreStores(columns, views);
  return getMatchingSavedView(query, columns, views);
}

// Back and Forward land on another entry, so the view applied is whichever one that entry's query is, or none.
export async function matchAppliedView(
  query: QueryStore,
  columns: ColumnStore,
  views: SavedViewStore,
): Promise<void> {
  views.setApplied(getMatchingPresetView(query));
  views.setApplied(await resolveAppliedView(query, columns, views));
}

// The URL may reach the store before or after the saved views are restored, so every arrival that moves the query matches the applied view again.
export async function navigateToUrl(
  sync: UrlSync,
  query: QueryStore,
  columns: ColumnStore,
  views: SavedViewStore,
  queryString: string,
): Promise<void> {
  if (sync.navigate(queryString)) {
    await matchAppliedView(query, columns, views);
  }
}

export async function restoreSavedViews(
  query: QueryStore,
  columns: ColumnStore,
  views: SavedViewStore,
): Promise<void> {
  if (views.getState().applied !== null) {
    return;
  }
  const applied = await resolveAppliedView(query, columns, views);
  if (views.getState().applied === null) {
    views.setApplied(applied);
  }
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
  const { query: nextQuery, layout } = readUrlState(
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
): SavedViewActions {
  const ready = () => restoreStores(columns, views);
  return {
    saveView: async (name): Promise<ViewNameProblem | null> => {
      await ready();
      const problem = validateName(query, views, name);
      if (problem) {
        return problem;
      }
      const state = views.getState();
      const next = addSavedView(
        state.views,
        name,
        readViewSnapshot(query, columns),
      );
      views.setViews(next, { type: "saved", id: next[next.length - 1].id });
      return null;
    },
    applyView: async (id) => {
      await ready();
      const view = getSavedView(views.getState().views, id);
      if (!view || query.getEdit()) {
        return;
      }
      applyQueryString(query, view.query);
      columns.setColumns(view.columns);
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
          query.getLayout(),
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
        overwriteSavedView(state.views, id, readViewSnapshot(query, columns)),
        { type: "saved", id },
      );
    },
  };
}
