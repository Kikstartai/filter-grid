import {
  createStore,
  getField,
  readRowKey,
  type DataSource,
  type GridRow,
  type QueryStore,
  type RowStore,
  type Store,
  type BaseFieldDef,
  type BaseGridDef,
} from "@kikstart/query-grid";
import {
  createDraftStore,
  type CellRef,
  type DraftStore,
} from "@kikstart/query-grid/edit";

import type { EditText } from "../use-edit-settings.ts";
import type { CellTip } from "./cell-tip.ts";
import { resolveReadOnlyReason } from "./edit-text.ts";

export interface HeldLeave {
  leave: () => void;
  stay: () => void;
}

export interface EditStatus {
  notice: CellTip | null;
  saving: boolean;
  failure: string | null;
  prompt: HeldLeave | null;
}

export interface EditSettings {
  source: DataSource;
  text: EditText;
  editable: string[];
  editLimit: number;
}

export interface EditSessionDeps {
  def: BaseGridDef;
  query: QueryStore;
  rows: RowStore;
  reloadSummaries: () => void;
  announce: (text: string) => void;
  onDiscard: (changes: number) => void;
  settings: EditSettings;
}

export interface SessionCore extends Omit<EditSessionDeps, "settings"> {
  drafts: DraftStore;
  status: Store<EditStatus>;
  patch: (change: Partial<EditStatus>) => void;
  settings: () => EditSettings;
  configure: (next: EditSettings) => void;
  keyOf: (row: GridRow) => string;
  isEditable: (field: BaseFieldDef) => boolean;
  refuse: (ref: CellRef, field: BaseFieldDef) => void;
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
  const readOnlyReason = (field: BaseFieldDef) =>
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
