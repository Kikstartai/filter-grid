export interface ColumnState {
  key: string;
  width: number;
  visible: boolean;
  pinned: boolean;
}

export interface SavedView {
  id: string;
  name: string;
  query: string;
  columns: ColumnState[];
}

export interface ViewSnapshot {
  query: string;
  columns: ColumnState[];
}

export interface ViewPersistence {
  load: () => unknown | Promise<unknown>;
  save: (views: SavedView[]) => void | Promise<void>;
}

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
  snapshot: ViewSnapshot,
): SavedView[] {
  if (validateViewName(views, name) !== null) {
    return views;
  }
  return [
    ...views,
    {
      id: createViewId(views),
      name: normalizeViewName(name),
      query: snapshot.query,
      columns: snapshot.columns,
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
  snapshot: ViewSnapshot,
): SavedView[] {
  return views.map((view) =>
    view.id === id
      ? { ...view, query: snapshot.query, columns: snapshot.columns }
      : view,
  );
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
): boolean {
  return (
    view.query !== snapshot.query ||
    !sameColumns(view.columns, snapshot.columns)
  );
}

export function getMatchingView(
  views: SavedView[],
  snapshot: ViewSnapshot,
): SavedView | null {
  return views.find((view) => !isViewModified(view, snapshot)) ?? null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function normalizeColumnState(value: unknown): ColumnState | null {
  if (
    !isRecord(value) ||
    typeof value.key !== "string" ||
    typeof value.width !== "number" ||
    !Number.isInteger(value.width) ||
    value.width <= 0 ||
    typeof value.visible !== "boolean" ||
    typeof value.pinned !== "boolean"
  ) {
    return null;
  }
  return {
    key: value.key,
    width: value.width,
    visible: value.visible,
    pinned: value.pinned,
  };
}

function normalizeSavedView(value: unknown): SavedView | null {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    value.id === "" ||
    typeof value.name !== "string" ||
    normalizeViewName(value.name) === "" ||
    typeof value.query !== "string" ||
    !Array.isArray(value.columns)
  ) {
    return null;
  }
  const columns = value.columns.flatMap(
    (column: unknown) => normalizeColumnState(column) ?? [],
  );
  return {
    id: value.id,
    name: normalizeViewName(value.name),
    query: value.query,
    columns: columns.filter(
      (column, index) =>
        columns.findIndex((other) => other.key === column.key) === index,
    ),
  };
}

export function normalizeSavedViews(stored: unknown): SavedView[] {
  if (!Array.isArray(stored)) {
    return [];
  }
  return stored.reduce<SavedView[]>((views, item: unknown) => {
    const view = normalizeSavedView(item);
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
