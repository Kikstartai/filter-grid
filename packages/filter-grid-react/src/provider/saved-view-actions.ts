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
  validateViewName,
  type AppliedView,
  type QueryStore,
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

function getMatchingAppliedView(
  query: QueryStore,
  columns: ColumnStore,
  views: SavedViewStore,
): AppliedView | null {
  const preset = getMatchingPreset(
    query.def,
    query.capabilities,
    query.getQuery(),
    query.getLayout(),
  );
  if (preset) {
    return { type: "preset", id: preset.id };
  }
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

// Back and Forward land on another entry, so the view applied is whichever one that entry's query is, or none.
export async function matchAppliedView(
  query: QueryStore,
  columns: ColumnStore,
  views: SavedViewStore,
): Promise<void> {
  await restoreStores(columns, views);
  views.setApplied(getMatchingAppliedView(query, columns, views));
}

export async function restoreSavedViews(
  query: QueryStore,
  columns: ColumnStore,
  views: SavedViewStore,
): Promise<void> {
  await restoreStores(columns, views);
  if (views.getState().applied === null) {
    views.setApplied(getMatchingAppliedView(query, columns, views));
  }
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
      const state = views.getState();
      const problem = validateViewName(state.views, name);
      if (problem) {
        return problem;
      }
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
      await ready();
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
      const state = views.getState();
      const problem = validateViewName(state.views, name, id);
      if (problem) {
        return problem;
      }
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
