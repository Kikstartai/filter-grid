import {
  addSavedView,
  validateViewName,
  getMatchingView,
  getSavedView,
  overwriteSavedView,
  removeSavedView,
  renameSavedView,
  type QueryStore,
  type ViewNameProblem,
  type ViewSnapshot,
} from "@kikstart/query-grid";

import type { ColumnStore } from "../components/column-state.ts";
import type { SavedViewStore } from "../components/saved-view-store.ts";
import type { QueryGridActions } from "./query-grid-context.tsx";
import { encodeUrlState, encodeView, readUrlState } from "./url-state.ts";

export type SavedViewActions = Pick<
  QueryGridActions,
  "saveView" | "applyView" | "renameView" | "deleteView" | "saveOverView"
>;

export function readViewSnapshot(
  query: QueryStore,
  columns: ColumnStore,
): ViewSnapshot {
  return { query: encodeView(query), columns: columns.getColumns() };
}

export async function restoreSavedViews(
  query: QueryStore,
  columns: ColumnStore,
  views: SavedViewStore,
): Promise<void> {
  await Promise.all([columns.restore(), views.restore()]);
  const { appliedId } = views.getState();
  if (appliedId === null) {
    views.setApplied(
      getMatchingView(views.getState().views, readViewSnapshot(query, columns))
        ?.id ?? null,
    );
  }
}

export function createSavedViewActions(
  query: QueryStore,
  columns: ColumnStore,
  views: SavedViewStore,
): SavedViewActions {
  const ready = () => Promise.all([columns.restore(), views.restore()]);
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
      views.setViews(next, next[next.length - 1].id);
      return null;
    },
    applyView: async (id) => {
      await ready();
      const view = getSavedView(views.getState().views, id);
      if (!view) {
        return;
      }
      const { query: nextQuery, view: gridView } = readUrlState(
        query.def,
        query.capabilities,
        view.query,
      );
      const target = encodeUrlState(query.def, query.capabilities, {
        query: nextQuery,
        view: gridView,
        edit: false,
      });
      // A change the edit guard holds lands later or never, so the columns and applied id follow the next change the store reports.
      const stop = query.subscribe(() => {
        stop();
        if (encodeView(query) !== target) {
          return;
        }
        columns.setColumns(view.columns);
        views.setApplied(id);
      });
      query.replace(nextQuery, gridView, "push");
    },
    renameView: async (id, name): Promise<ViewNameProblem | null> => {
      await ready();
      const state = views.getState();
      const problem = validateViewName(state.views, name, id);
      if (problem) {
        return problem;
      }
      views.setViews(renameSavedView(state.views, id, name), state.appliedId);
      return null;
    },
    deleteView: async (id) => {
      await ready();
      const state = views.getState();
      views.setViews(
        removeSavedView(state.views, id),
        state.appliedId === id ? null : state.appliedId,
      );
    },
    saveOverView: async (id) => {
      await ready();
      const state = views.getState();
      views.setViews(
        overwriteSavedView(state.views, id, readViewSnapshot(query, columns)),
        id,
      );
    },
  };
}
