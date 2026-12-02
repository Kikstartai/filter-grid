"use client";

import { announce } from "@ui-sdk/core";
import { Button } from "@ui-sdk/react/button";
import {
  createContext,
  use,
  useEffect,
  useLayoutEffect,
  useState,
  useTransition,
  type ReactNode,
} from "react";

import { createStore, type QueryState } from "@kikstart/filter-grid";

import { GridEditContext, type GridEditing } from "../components/grid-edit.ts";
import { PencilIcon } from "../components/icons.tsx";
import {
  countParams,
  useLocale,
  useMessages,
  type FilterGridMessages,
} from "../components/messages.tsx";
import { FILL_COLUMN_STYLE } from "../components/part-props.ts";
import { useStoreValue } from "../components/use-store-value.ts";
import {
  useFilterGridActions,
  useFilterGridMeta,
  useFilterGridState,
} from "../react/filter-grid-context.tsx";
import {
  useEditMode,
  useGridLayout,
  useQueryState,
} from "../react/filter-grid-hooks.ts";
import { DataGrid, type DataGridProps } from "../ui/data-grid.tsx";
import { useEditable, useEditLimit, useEditText } from "./use-edit-settings.ts";

type EditingModule = typeof import("./session/index.ts");

interface OpenSession {
  module: EditingModule;
  session: ReturnType<EditingModule["createEditSession"]>;
  parts: ReturnType<EditingModule["createGridEditParts"]>;
}

interface ModuleLoad {
  module: EditingModule | null;
  failed: boolean;
}

type EditModeState =
  | "unavailable"
  | "grouped"
  | "read"
  | "opening"
  | "failed"
  | "open";

interface EditModeValue {
  state: EditModeState;
  start: () => void;
}

const EditModeContext = createContext<EditModeValue | null>(null);

const moduleLoad = createStore<ModuleLoad>({ module: null, failed: false });
let loadingModule: Promise<EditingModule | null> | null = null;

// A failed fetch is not kept: the next Edit press fetches again, but nothing retries on its own.
function loadEditing(): Promise<EditingModule | null> {
  const { module } = moduleLoad.get();
  if (module !== null) {
    return Promise.resolve(module);
  }
  loadingModule ??= import("./session/index.ts").then(
    (loaded) => {
      loadingModule = null;
      moduleLoad.set({ module: loaded, failed: false });
      return loaded;
    },
    () => {
      loadingModule = null;
      moduleLoad.set({ module: null, failed: true });
      return null;
    },
  );
  return loadingModule;
}

function preloadEditing(): void {
  if (!moduleLoad.get().failed) {
    void loadEditing();
  }
}

function useGrouped(): boolean {
  const { query } = useFilterGridState();
  return useStoreValue(
    query.subscribe,
    () => query.getQuery().group.length > 0,
  );
}

function useCanEdit(): boolean {
  const layout = useGridLayout();
  const editable = useEditable();
  return layout === "table" && editable.length > 0;
}

function useOpenSession(
  module: EditingModule | null,
  onDiscard: (changes: number) => void,
): OpenSession | null {
  const { def, source } = useFilterGridMeta();
  const { query, rows, count, total, facet } = useFilterGridState();
  const text = useEditText();
  const editable = useEditable();
  const editLimit = useEditLimit();
  const [open, setOpen] = useState<OpenSession | null>(null);
  const settings = { source, text, editable, editLimit };
  useLayoutEffect(() => {
    open?.session.configure(settings);
  });
  if (module !== null && open === null) {
    const session = module.createEditSession({
      def,
      query,
      rows,
      reloadSummaries: () => {
        count.reload();
        total.reload();
        facet.reload();
      },
      announce,
      onDiscard,
      settings,
    });
    const next = {
      module,
      session,
      parts: module.createGridEditParts(session),
    };
    setOpen(next);
    return next;
  }
  if (module === null && open !== null) {
    setOpen(null);
    return null;
  }
  return open;
}

function useGridEditing(open: OpenSession | null): GridEditing | null {
  const { def } = useFilterGridMeta();
  const editable = useEditable();
  const messages = useMessages();
  if (open === null) {
    return null;
  }
  return {
    ...open.parts,
    readOnly: open.module.listReadOnlyReasons(def.fields, editable, messages),
  };
}

interface ModeInput {
  canEdit: boolean;
  grouped: boolean;
  editing: boolean;
  open: boolean;
  failed: boolean;
  pressed: boolean;
}

function resolveModeState(input: ModeInput): EditModeState {
  if (!input.canEdit) {
    return "unavailable";
  }
  if (input.grouped) {
    return "grouped";
  }
  if (input.open) {
    return "open";
  }
  if (input.failed && !input.pressed) {
    return "failed";
  }
  return input.editing || input.pressed ? "opening" : "read";
}

function resolveButtonTitle(
  state: EditModeState,
  messages: FilterGridMessages,
): string | undefined {
  if (state === "grouped") {
    return messages.editUnavailableGrouped;
  }
  return state === "failed" ? messages.editLoadFailed : undefined;
}

export function EditButton() {
  const messages = useMessages();
  const mode = use(EditModeContext);
  if (mode === null || mode.state === "unavailable" || mode.state === "open") {
    return null;
  }
  const { state } = mode;
  return (
    <Button
      className="qg-edit-start"
      data-edit-start
      disabled={state === "grouped" || state === "opening"}
      focusableWhenDisabled
      aria-busy={state === "opening" || undefined}
      title={resolveButtonTitle(state, messages)}
      onPointerEnter={preloadEditing}
      onFocus={preloadEditing}
      onClick={mode.start}
    >
      <PencilIcon />
      {messages.editStart}
    </Button>
  );
}

export interface EditableDataGridProps extends DataGridProps {
  children?: ReactNode;
}

function EditableGrid({ children, ...props }: EditableDataGridProps) {
  if (children === undefined) {
    return <DataGrid {...props} />;
  }
  return <DataGrid.Root {...props}>{children}</DataGrid.Root>;
}

interface Discarded {
  changes: number;
  query: QueryState;
}

interface DiscardNoticeProps {
  discarded: Discarded;
}

// The notice stays until the query moves on, so it describes the page it was shown on.
function DiscardNotice({ discarded }: DiscardNoticeProps) {
  const messages = useMessages();
  const locale = useLocale();
  const query = useQueryState();
  if (discarded.query !== query) {
    return null;
  }
  return (
    <p className="qg-notice" role="status" data-part="edit-discarded">
      <bdi>
        {messages.editDiscarded(countParams(discarded.changes, locale))}
      </bdi>
    </p>
  );
}

interface SessionChromeProps {
  open: OpenSession;
}

function SessionChrome({ open }: SessionChromeProps) {
  const { EditChrome } = open.module;
  return <EditChrome session={open.session} />;
}

// The session is created in the render that turns Edit mode on, so the chrome, the grid's rows and the grid element itself change in one commit.
export function EditableDataGrid({
  children,
  ...props
}: EditableDataGridProps) {
  const messages = useMessages();
  const { setEdit } = useFilterGridActions();
  const canEdit = useCanEdit();
  const grouped = useGrouped();
  const modeOn = useEditMode();
  const editable = useEditable();
  const editing = modeOn && editable.length > 0;
  const { module, failed } = useStoreValue(
    moduleLoad.subscribe,
    moduleLoad.get,
  );
  const [pressed, startTransition] = useTransition();
  const { query } = useFilterGridState();
  const [discarded, setDiscarded] = useState<Discarded | null>(null);
  const [wasEditing, setWasEditing] = useState(editing);
  if (editing !== wasEditing) {
    setWasEditing(editing);
    if (editing) {
      setDiscarded(null);
    }
  }
  const open = useOpenSession(editing ? module : null, (changes) =>
    setDiscarded({ changes, query: query.getQuery() }),
  );
  const grid = useGridEditing(open);
  const mode: EditModeValue = {
    state: resolveModeState({
      canEdit,
      grouped,
      editing,
      open: open !== null,
      failed,
      pressed,
    }),
    start: () =>
      startTransition(async () => {
        if ((await loadEditing()) === null) {
          announce(messages.editLoadFailed);
          return;
        }
        setEdit(true);
      }),
  };
  useEffect(() => {
    if (editing && module === null && !failed) {
      void loadEditing();
    }
  }, [editing, module, failed]);
  return (
    <EditModeContext value={mode}>
      <div
        className="qg-editable"
        data-part="editable-grid"
        style={FILL_COLUMN_STYLE}
      >
        <GridEditContext value={grid}>
          {open ? <SessionChrome open={open} /> : null}
          {discarded ? <DiscardNotice discarded={discarded} /> : null}
          <EditableGrid {...props}>{children}</EditableGrid>
        </GridEditContext>
      </div>
    </EditModeContext>
  );
}
