import {
  createStore,
  getField,
  readRowKey,
  type DataSource,
  type GridRow,
  type GridValue,
  type GuardedChange,
  type QueryStore,
  type RowStore,
  type Store,
} from "@kikstart/query-grid";
import {
  createDraftStore,
  type CellRef,
  type DraftStore,
} from "@kikstart/query-grid/edit";

import type { FieldDef, GridDef } from "../../components/fields.ts";
import type { EditText } from "../use-edit-settings.ts";
import { EDITOR_TYPES, resolveReadOnlyReason } from "./edit-text.ts";

export interface EditNotice extends CellRef {
  reason: string;
}

export interface EditStatus {
  notice: EditNotice | null;
  saving: boolean;
  failure: string | null;
  prompt: GuardedChange | null;
}

export interface EditSettings {
  text: EditText;
  editable: string[];
  editLimit: number;
}

export interface EditSessionDeps {
  def: GridDef;
  source: DataSource;
  query: QueryStore;
  rows: RowStore;
  reloadSummaries: () => void;
  announce: (text: string) => void;
  settings: EditSettings;
}

// What every job of one session shares: the drafts, the status the chrome draws, and the settings the application last passed.
export interface SessionCore extends Omit<EditSessionDeps, "settings"> {
  drafts: DraftStore;
  status: Store<EditStatus>;
  patch: (change: Partial<EditStatus>) => void;
  settings: () => EditSettings;
  configure: (next: EditSettings) => void;
  keyOf: (row: GridRow) => string;
  isEditable: (field: FieldDef) => boolean;
  baseValue: (ref: CellRef) => GridValue;
  refuse: (ref: CellRef, field: FieldDef) => void;
  clearNotice: () => void;
}

export function createSessionCore(deps: EditSessionDeps): SessionCore {
  const { def, rows } = deps;
  const drafts = createDraftStore((key) => getField(def, key));
  const status = createStore<EditStatus>({
    notice: null,
    saving: false,
    failure: null,
    prompt: null,
  });
  let settings = deps.settings;
  const patch = (change: Partial<EditStatus>) =>
    status.set({ ...status.get(), ...change });
  const keyOf = (row: GridRow) => readRowKey(def, row);
  return {
    ...deps,
    drafts,
    status,
    patch,
    settings: () => settings,
    configure: (next) => {
      settings = next;
    },
    keyOf,
    isEditable: (field) =>
      settings.editable.includes(field.key) &&
      EDITOR_TYPES.includes(field.type),
    baseValue: (ref) => {
      const row = rows.getState().rows.find((item) => keyOf(item) === ref.id);
      return row?.[ref.field] ?? null;
    },
    refuse: (ref, field) => {
      const reason =
        resolveReadOnlyReason(
          field,
          settings.editable,
          settings.text.messages,
        ) ?? "";
      patch({ notice: { id: ref.id, field: ref.field, reason } });
      deps.announce(reason);
    },
    clearNotice: () => {
      if (status.get().notice) {
        patch({ notice: null });
      }
    },
  };
}
