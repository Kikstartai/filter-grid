"use client";

import { announce } from "@ui-sdk/core";
import { Button } from "@ui-sdk/react/button";
import {
  use,
  useEffect,
  useState,
  useSyncExternalStore,
  useTransition,
  type ReactNode,
} from "react";

import { createEmitter } from "@kikstart/query-grid";

import { GridEditContext, type GridEditing } from "../components/grid-edit.ts";
import { PencilIcon } from "../components/icons.tsx";
import {
  useMessages,
  type QueryGridMessages,
} from "../components/messages.tsx";
import { FILL_COLUMN_STYLE } from "../components/part-props.ts";
import {
  useQueryGridActions,
  useQueryGridMeta,
  useQueryGridState,
} from "../react/query-grid-context.tsx";
import {
  useEditMode,
  useGridView,
  useLimitsState,
  useQueryState,
} from "../react/query-grid-hooks.ts";
import { DataGrid, type DataGridProps } from "../ui/data-grid.tsx";
import { useEditable, useEditLimit, useEditText } from "./use-edit-settings.ts";

type EditingModule = typeof import("./session/index.ts");

type LoadStatus = "idle" | "loading" | "failed";

interface OpenSession {
  module: EditingModule;
  session: ReturnType<EditingModule["createEditSession"]>;
  parts: ReturnType<EditingModule["createGridEditParts"]>;
}

const loadChanged = createEmitter();
let loadedModule: EditingModule | null = null;
let loadStatus: LoadStatus = "idle";
let loadingModule: Promise<EditingModule | null> | null = null;

function setLoadStatus(status: LoadStatus): void {
  loadStatus = status;
  loadChanged.emit();
}

// A failed fetch is not kept: the next Edit press fetches again, but nothing retries on its own.
function loadEditing(): Promise<EditingModule | null> {
  if (loadedModule !== null) {
    return Promise.resolve(loadedModule);
  }
  if (loadingModule === null) {
    setLoadStatus("loading");
    loadingModule = import("./session/index.ts").then(
      (module) => {
        loadedModule = module;
        loadingModule = null;
        setLoadStatus("idle");
        return module;
      },
      () => {
        loadingModule = null;
        setLoadStatus("failed");
        return null;
      },
    );
  }
  return loadingModule;
}

function preloadEditing(): void {
  if (loadStatus === "idle") {
    void loadEditing();
  }
}

function useEditingModule(): EditingModule | null {
  return useSyncExternalStore(
    loadChanged.add,
    () => loadedModule,
    () => null,
  );
}

function useLoadStatus(): LoadStatus {
  return useSyncExternalStore(
    loadChanged.add,
    () => loadStatus,
    () => "idle",
  );
}

function useCanEdit(): boolean {
  const limits = useLimitsState();
  return useGridView() === "grid" && (limits?.editable?.length ?? 0) > 0;
}

function useIsEditing(): boolean {
  const editing = useEditMode();
  const grouped = useQueryState().group.length > 0;
  return useCanEdit() && editing && !grouped;
}

function useOpenSession(module: EditingModule | null): OpenSession | null {
  const { def, source } = useQueryGridMeta();
  const { query, rows, count, total, facet } = useQueryGridState();
  const text = useEditText();
  const editable = useEditable();
  const editLimit = useEditLimit();
  const [open, setOpen] = useState<OpenSession | null>(null);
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
      announce: module.announce,
      settings: { text, editable, editLimit, source },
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
  const { def } = useQueryGridMeta();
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

function resolveButtonTitle(
  messages: QueryGridMessages,
  grouped: boolean,
  failed: boolean,
): string | undefined {
  if (grouped) {
    return messages.editHeldGrouped;
  }
  return failed ? messages.editLoadFailed : undefined;
}

export function EditButton() {
  const messages = useMessages();
  const editing = useEditMode();
  const canEdit = useCanEdit();
  const session = use(GridEditContext);
  const status = useLoadStatus();
  const grouped = useQueryState().group.length > 0;
  const { setEdit } = useQueryGridActions();
  const [pressed, startTransition] = useTransition();
  if (session !== null || !canEdit) {
    return null;
  }
  const failed = status === "failed";
  const busy = pressed || (editing && !failed);
  return (
    <Button
      className="qg-edit-start"
      data-edit-start
      disabled={grouped || busy}
      focusableWhenDisabled
      aria-busy={busy || undefined}
      title={resolveButtonTitle(messages, grouped, failed)}
      onPointerEnter={preloadEditing}
      onFocus={preloadEditing}
      onClick={() =>
        startTransition(async () => {
          const module = await loadEditing();
          if (module === null) {
            announce(messages.editLoadFailed);
            return;
          }
          setEdit(true);
        })
      }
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
  const editing = useIsEditing();
  const module = useEditingModule();
  const status = useLoadStatus();
  const open = useOpenSession(editing ? module : null);
  const grid = useGridEditing(open);
  useEffect(() => {
    if (editing && module === null && status === "idle") {
      void loadEditing();
    }
  }, [editing, module, status]);
  return (
    <div
      className="qg-editable"
      data-part="editable-grid"
      style={FILL_COLUMN_STYLE}
    >
      {open ? <SessionChrome open={open} /> : null}
      <GridEditContext value={grid}>
        <EditableGrid {...props}>{children}</EditableGrid>
      </GridEditContext>
    </div>
  );
}
