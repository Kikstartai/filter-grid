import {
  addSavedView,
  checkViewName,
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
import { encodeStore, readUrlState } from "./url-state.ts";

export type SavedViewActions = Pick<
  QueryGridActions,
  "saveView" | "applyView" | "renameView" | "deleteView" | "saveOverView"
>;

export function readViewSnapshot(
  store: QueryStore,
  columns: ColumnStore,
): ViewSnapshot {
  return { query: encodeStore(store), columns: columns.getColumns() };
}

export async function restoreSavedViews(
  store: QueryStore,
  columns: ColumnStore,
  views: SavedViewStore,
): Promise<void> {
  await Promise.all([columns.restore(), views.restore()]);
  const { appliedId } = views.getState();
  if (appliedId === null) {
    views.setApplied(
      getMatchingView(views.getState().views, readViewSnapshot(store, columns))
        ?.id ?? null,
    );
  }
}

export function createSavedViewActions(
  store: QueryStore,
  columns: ColumnStore,
  views: SavedViewStore,
): SavedViewActions {
  const ready = () => Promise.all([columns.restore(), views.restore()]);
  return {
    saveView: async (name): Promise<ViewNameProblem | null> => {
      await ready();
      const state = views.getState();
      const problem = checkViewName(state.views, name);
      if (problem) {
        return problem;
      }
      const next = addSavedView(
        state.views,
        name,
        readViewSnapshot(store, columns),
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
      const { capabilities } = store.getOfferContext();
      const { query, view: gridView } = readUrlState(
        store.def,
        capabilities,
        view.query,
      );
      store.replace(query, gridView, "push");
      columns.setColumns(view.columns);
      views.setApplied(id);
    },
    renameView: async (id, name): Promise<ViewNameProblem | null> => {
      await ready();
      const state = views.getState();
      const problem = checkViewName(state.views, name, id);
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
        overwriteSavedView(state.views, id, readViewSnapshot(store, columns)),
        id,
      );
    },
  };
}
