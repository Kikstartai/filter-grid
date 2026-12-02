import {
  createStore,
  getField,
  readRowKey,
  type DataSource,
  type GridRow,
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
import type { CellTip } from "./cell-tip.ts";
import { resolveReadOnlyReason } from "./edit-text.ts";

export interface EditStatus {
  notice: CellTip | null;
  saving: boolean;
  failure: string | null;
  prompt: GuardedChange | null;
}

export interface EditSettings {
  source: DataSource;
  text: EditText;
  editable: string[];
  editLimit: number;
}

export interface EditSessionDeps {
  def: GridDef;
  query: QueryStore;
  rows: RowStore;
  reloadSummaries: () => void;
  announce: (text: string) => void;
  settings: EditSettings;
}

export interface SessionCore extends Omit<EditSessionDeps, "settings"> {
  drafts: DraftStore;
  status: Store<EditStatus>;
  patch: (change: Partial<EditStatus>) => void;
  settings: () => EditSettings;
  configure: (next: EditSettings) => void;
  keyOf: (row: GridRow) => string;
  isEditable: (field: FieldDef) => boolean;
  refuse: (ref: CellRef, field: FieldDef) => void;
  clearNotice: () => void;
}

export function createSessionCore(deps: EditSessionDeps): SessionCore {
  const { def } = deps;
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
  const readOnlyReason = (field: FieldDef) =>
    resolveReadOnlyReason(field, settings.editable, settings.text.messages);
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
    isEditable: (field) => readOnlyReason(field) === null,
    refuse: (ref, field) => {
      const reason = readOnlyReason(field) ?? "";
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
