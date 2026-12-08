import type { DataSource } from "../model/data-source.ts";
import type { EditFailure } from "../model/edits.ts";
import {
  getField,
  readRowKey,
  type BaseFieldDef,
  type BaseGridDef,
  type GridRow,
  type GridValue,
} from "../model/grid-def.ts";
import type { QueryStore } from "../model/query-store.ts";
import type { RowPanelStore } from "../model/row-panel-state.ts";
import type { RowStore } from "../model/row-store.ts";
import { createStore, type Store } from "../model/store.ts";
import {
  createDraftStore,
  type CellRef,
  type DraftStore,
} from "./draft-store.ts";
import { commitDraftText, readDraftText } from "./draft-text.ts";
import { saveDrafts } from "./save-drafts.ts";
import type { PromptAnswer } from "./session/leaving.ts";
import type { HeldLeave } from "./session/session-core.ts";
import {
  resolveReadOnlyReason,
  resolveRowUnavailableReason,
  type EditText,
} from "./session/edit-text.ts";

export interface RowEditSettings {
  source: DataSource;
  text: EditText;
  editable: string[];
  editLimit: number;
}

export interface RowEditDeps {
  def: BaseGridDef;
  query: QueryStore;
  rows: RowStore;
  panel: RowPanelStore;
  reloadSummaries: () => void;
  announce: (text: string) => void;
  settings: RowEditSettings;
}

export interface RowDiscard {
  changes: number;
  key: string | null;
}

export interface RowEditStatus {
  key: string | null;
  typing: string | null;
  saving: boolean;
  failure: string | null;
  prompt: HeldLeave | null;
  discarded: RowDiscard | null;
}

export interface RowEdit {
  drafts: DraftStore;
  status: Store<RowEditStatus>;
  configure: (settings: RowEditSettings) => void;
  getReadOnlyReason: (field: BaseFieldDef) => string | null;
  start: (key: string) => void;
  readText: (row: GridRow, field: string) => string;
  type: (
    row: GridRow,
    field: string,
    text: string,
    expected: GridValue,
  ) => void;
  commitTyping: () => void;
  cancelField: (field: string) => boolean;
  getUnavailableReason: () => string | null;
  save: () => Promise<boolean>;
  cancel: () => void;
  requestCancel: () => void;
  holdLeave: (leave: () => void) => boolean;
  answerPrompt: (answer: PromptAnswer) => Promise<void>;
  keepMine: (row: GridRow, field: string) => void;
  takeTheirs: (row: GridRow, field: string) => void;
  watch: () => () => void;
  listen: () => () => void;
}

interface Typing {
  row: GridRow;
  field: string;
  text: string;
  expected: GridValue;
}

const IDLE: RowEditStatus = {
  key: null,
  typing: null,
  saving: false,
  failure: null,
  prompt: null,
  discarded: null,
};

export function createRowEdit(deps: RowEditDeps): RowEdit {
  const { def, query, rows, panel } = deps;
  const drafts = createDraftStore((key) => getField(def, key));
  const status = createStore<RowEditStatus>(IDLE);
  let settings = deps.settings;
  let typing: Typing | null = null;
  const patch = (change: Partial<RowEditStatus>) =>
    status.set({ ...status.get(), ...change });
  const textOptions = () => {
    const { locale, currency, timeZone } = settings.text;
    return { locale, currency, timeZone };
  };
  const refOf = (row: GridRow, field: string): CellRef => ({
    id: readRowKey(def, row),
    field,
  });
  const hasDrafts = () => drafts.getSummary().changes > 0;

  const commitTyping = () => {
    const held = typing;
    typing = null;
    if (!held) {
      return;
    }
    const field = getField(def, held.field);
    if (field) {
      commitDraftText(
        drafts,
        field,
        refOf(held.row, held.field),
        held.text,
        held.expected,
        textOptions(),
      );
    }
    patch({ typing: null });
  };

  const dropDrafts = () => {
    if (status.get().saving) {
      return false;
    }
    typing = null;
    drafts.reset();
    patch({ typing: null, failure: null, prompt: null });
    return true;
  };

  const leaveEdit = () => {
    if (dropDrafts()) {
      patch({ key: null });
    }
  };

  const getUnavailableReason = () =>
    resolveRowUnavailableReason(
      drafts.getSummary(),
      settings.editLimit,
      settings.text.format,
    );

  const refuse = (failures: EditFailure[]) => {
    const { format, formatProblem } = settings.text;
    const unmatched = failures.find(
      (failure) => drafts.getDraft(failure.id, failure.field) === null,
    );
    const failure = unmatched
      ? format("edit-save-failed", { reason: formatProblem(unmatched) })
      : null;
    patch({ saving: false, failure });
    deps.announce(
      failure ??
        format("row-panel-save-refused", {
          count: drafts.getSummary().problems,
        }),
    );
  };

  const save = async () => {
    commitTyping();
    if (status.get().saving) {
      return false;
    }
    const held = getUnavailableReason();
    if (held !== null) {
      deps.announce(held);
      return false;
    }
    patch({ saving: true, failure: null });
    const outcome = await saveDrafts({
      def,
      source: settings.source,
      rows,
      drafts,
      reloadSummaries: deps.reloadSummaries,
    });
    const { format, formatProblem } = settings.text;
    if (outcome.type === "refused") {
      refuse(outcome.failures);
      followQuery();
      return false;
    }
    if (outcome.type === "failed") {
      const failure = format("edit-save-failed", {
        reason: formatProblem(outcome.problem),
      });
      patch({ saving: false, failure });
      deps.announce(failure);
      followQuery();
      return false;
    }
    patch({ saving: false, key: null });
    deps.announce(format("edit-saved", { count: outcome.count }));
    return true;
  };

  const holdLeave = (leave: () => void) => {
    commitTyping();
    if (status.get().saving) {
      return true;
    }
    if (!hasDrafts()) {
      return false;
    }
    patch({ prompt: { leave } });
    return true;
  };

  function followQuery() {
    const { key } = status.get();
    if (key === null) {
      return;
    }
    if (query.getOpenRow() === key && !query.getEdit()) {
      return;
    }
    commitTyping();
    const changes = drafts.getSummary().changes;
    // A navigation during a save is followed once the save settles, so the panel never holds drafts for a row it no longer shows.
    if (!dropDrafts()) {
      return;
    }
    patch({
      key: null,
      discarded: changes > 0 ? { changes, key: query.getOpenRow() } : null,
    });
    if (changes > 0) {
      deps.announce(settings.text.format("edit-discarded", { count: changes }));
    }
  }

  const watchQuery = () => query.subscribe(followQuery);

  const watchHolding = () => {
    let release: (() => void) | null = null;
    const update = () => {
      const holding =
        status.get().key !== null && (hasDrafts() || typing !== null);
      if (holding && release === null) {
        release = panel.hold(holdLeave);
      }
      if (!holding && release !== null) {
        release();
        release = null;
      }
    };
    const stopDrafts = drafts.subscribe(update);
    const stopStatus = status.subscribe(update);
    update();
    return () => {
      stopDrafts();
      stopStatus();
      release?.();
    };
  };

  const watch = () => {
    const stopQuery = watchQuery();
    const stopHolding = watchHolding();
    return () => {
      stopQuery();
      stopHolding();
    };
  };

  return {
    drafts,
    status,
    configure: (next) => {
      settings = next;
    },
    getReadOnlyReason: (field) =>
      resolveReadOnlyReason(field, settings.editable, settings.text.format),
    start: (key) => {
      if (status.get().key === key) {
        return;
      }
      dropDrafts();
      patch({ key, discarded: null });
    },
    readText: (row, field) => {
      const fieldDef = getField(def, field);
      if (!fieldDef) {
        return "";
      }
      if (
        typing?.field === field &&
        readRowKey(def, typing.row) === readRowKey(def, row)
      ) {
        return typing.text;
      }
      return readDraftText(
        drafts,
        fieldDef,
        refOf(row, field),
        row[field] ?? null,
        textOptions(),
      );
    },
    type: (row, field, text, expected) => {
      if (typing && typing.field !== field) {
        commitTyping();
      }
      typing = {
        row,
        field,
        text,
        expected: typing ? typing.expected : expected,
      };
      if (status.get().typing !== field) {
        patch({ typing: field });
      }
    },
    commitTyping,
    cancelField: (field) => {
      if (typing?.field !== field) {
        return false;
      }
      typing = null;
      patch({ typing: null });
      return true;
    },
    getUnavailableReason,
    save,
    cancel: leaveEdit,
    requestCancel: () => {
      if (!holdLeave(leaveEdit)) {
        leaveEdit();
      }
    },
    holdLeave,
    answerPrompt: async (answer) => {
      const held = status.get().prompt;
      if (!held) {
        return;
      }
      patch({ prompt: null });
      if (answer === "keep") {
        return;
      }
      if (answer === "discard") {
        if (dropDrafts()) {
          held.leave();
        }
        return;
      }
      if (await save()) {
        held.leave();
      }
    },
    keepMine: (row, field) => drafts.keepMine([refOf(row, field)]),
    takeTheirs: (row, field) => drafts.takeTheirs([refOf(row, field)]),
    watch,
    listen: () => {
      const stopWatch = watch();
      const warn = (event: BeforeUnloadEvent) => {
        if (hasDrafts() || typing !== null) {
          event.preventDefault();
        }
      };
      window.addEventListener("beforeunload", warn);
      return () => {
        stopWatch();
        window.removeEventListener("beforeunload", warn);
      };
    },
  };
}
