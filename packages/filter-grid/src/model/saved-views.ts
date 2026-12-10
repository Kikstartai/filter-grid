import type { GridState } from "./grid-state.ts";

export interface ColumnState {
  key: string;
  width: number;
  visible: boolean;
  pinned: boolean;
}

export interface SavedView {
  id: string;
  name: string;
  state: GridState;
}

export interface ViewSnapshot {
  query: string;
  columns: ColumnState[];
}

export type ViewSnapshotReader = (state: GridState) => ViewSnapshot;

export type ViewNameProblem = "view_name_blank" | "view_name_taken";

export function normalizeViewName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

export function isSameViewName(a: string, b: string): boolean {
  return (
    normalizeViewName(a).toLowerCase() === normalizeViewName(b).toLowerCase()
  );
}

export function validateViewName(
  views: SavedView[],
  name: string,
  exceptId: string | null = null,
): ViewNameProblem | null {
  if (normalizeViewName(name) === "") {
    return "view_name_blank";
  }
  if (
    views.some(
      (view) => view.id !== exceptId && isSameViewName(view.name, name),
    )
  ) {
    return "view_name_taken";
  }
  return null;
}

export function createViewId(views: SavedView[]): string {
  const taken = new Set(views.map((view) => view.id));
  let next = views.length + 1;
  while (taken.has(`view-${next}`)) {
    next += 1;
  }
  return `view-${next}`;
}

export function addSavedView(
  views: SavedView[],
  name: string,
  state: GridState,
): SavedView[] {
  if (validateViewName(views, name) !== null) {
    return views;
  }
  return [
    ...views,
    {
      id: createViewId(views),
      name: normalizeViewName(name),
      state,
    },
  ];
}

export function renameSavedView(
  views: SavedView[],
  id: string,
  name: string,
): SavedView[] {
  if (validateViewName(views, name, id) !== null) {
    return views;
  }
  return views.map((view) =>
    view.id === id ? { ...view, name: normalizeViewName(name) } : view,
  );
}

export function removeSavedView(views: SavedView[], id: string): SavedView[] {
  return views.filter((view) => view.id !== id);
}

export function overwriteSavedView(
  views: SavedView[],
  id: string,
  state: GridState,
): SavedView[] {
  return views.map((view) => (view.id === id ? { ...view, state } : view));
}

export function getSavedView(
  views: SavedView[],
  id: string | null,
): SavedView | null {
  return views.find((view) => view.id === id) ?? null;
}

function sameColumns(a: ColumnState[], b: ColumnState[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (column, index) =>
        column.key === b[index].key &&
        column.width === b[index].width &&
        column.visible === b[index].visible &&
        column.pinned === b[index].pinned,
    )
  );
}

export function isViewModified(
  view: SavedView,
  snapshot: ViewSnapshot,
  read: ViewSnapshotReader,
): boolean {
  const saved = read(view.state);
  return (
    saved.query !== snapshot.query ||
    !sameColumns(saved.columns, snapshot.columns)
  );
}

export function getMatchingView(
  views: SavedView[],
  snapshot: ViewSnapshot,
  read: ViewSnapshotReader,
): SavedView | null {
  return views.find((view) => !isViewModified(view, snapshot, read)) ?? null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function normalizeSavedView(
  value: unknown,
  normalizeState: (stored: unknown) => GridState | null,
): SavedView | null {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    value.id === "" ||
    typeof value.name !== "string" ||
    normalizeViewName(value.name) === ""
  ) {
    return null;
  }
  const state = normalizeState(
    value.state ?? { query: value.query, layout: { columns: value.columns } },
  );
  return state
    ? { id: value.id, name: normalizeViewName(value.name), state }
    : null;
}

export function normalizeSavedViews(
  stored: unknown,
  normalizeState: (stored: unknown) => GridState | null,
): SavedView[] {
  if (!Array.isArray(stored)) {
    return [];
  }
  return stored.reduce<SavedView[]>((views, item: unknown) => {
    const view = normalizeSavedView(item, normalizeState);
    if (
      !view ||
      views.some((other) => other.id === view.id) ||
      validateViewName(views, view.name) !== null
    ) {
      return views;
    }
    return [...views, view];
  }, []);
}
