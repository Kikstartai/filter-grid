"use client";

import { Button } from "@ui-sdk/react/button";
import {
  use,
  useDeferredValue,
  useState,
  useTransition,
  type ReactNode,
} from "react";

import { GridEditContext, type GridEditing } from "../components/grid-edit.ts";
import { PencilIcon } from "../components/icons.tsx";
import { useMessages } from "../components/messages.tsx";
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

interface OpenSession {
  module: EditingModule;
  session: ReturnType<EditingModule["createEditSession"]>;
  parts: ReturnType<EditingModule["createGridEditParts"]>;
}

let loadedModule: EditingModule | null = null;
let loadingModule: Promise<EditingModule> | null = null;

// The session, the editors, the keys, the edit bar and the prompt are one chunk, fetched when Edit mode first turns on.
function loadEditing(): Promise<EditingModule> {
  loadingModule ??= import("./session/index.ts").then((module) => {
    loadedModule = module;
    return module;
  });
  return loadingModule;
}

function preloadEditing(): void {
  void loadEditing();
}

function useEditingModule(on: boolean): EditingModule | null {
  if (!on) {
    return null;
  }
  return loadedModule ?? use(loadEditing());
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

// The owner of Edit mode creates the session in the render that turns the mode on, so the grid and the chrome get it in the same commit.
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
      source,
      query,
      rows,
      reloadSummaries: () => {
        count.reload();
        total.reload();
        facet.reload();
      },
      announce: module.announce,
      settings: { text, editable, editLimit },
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

export function EditButton() {
  const messages = useMessages();
  const editing = useEditMode();
  const canEdit = useCanEdit();
  const grouped = useQueryState().group.length > 0;
  const { setEdit } = useQueryGridActions();
  const [loading, startTransition] = useTransition();
  if (editing || !canEdit) {
    return null;
  }
  return (
    <Button
      className="qg-edit-start"
      data-edit-start
      disabled={grouped}
      focusableWhenDisabled
      aria-busy={loading || undefined}
      title={grouped ? messages.editHeldGrouped : undefined}
      onPointerEnter={preloadEditing}
      onFocus={preloadEditing}
      onClick={() =>
        startTransition(async () => {
          await loadEditing();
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

// The grid stays the same element in and out of Edit mode, so the scroll position and the selected cell carry over; a mode turned on by the URL or Back waits on the chunk with the read grid on screen.
export function EditableDataGrid({
  children,
  ...props
}: EditableDataGridProps) {
  const editing = useDeferredValue(useIsEditing(), false);
  const open = useOpenSession(useEditingModule(editing));
  const grid = useGridEditing(open);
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
