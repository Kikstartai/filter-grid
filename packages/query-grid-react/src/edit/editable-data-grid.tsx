"use client";

import { Button } from "@ui-sdk/react/button";
import { lazy, Suspense, useState, type ReactNode } from "react";

import type { GridEditing } from "../components/grid-editing.ts";
import { PencilIcon } from "../components/icons.tsx";
import { useMessages } from "../components/messages.tsx";
import { FILL_COLUMN_STYLE } from "../components/part-props.ts";
import { useQueryGridActions } from "../react/query-grid-context.tsx";
import {
  useEditMode,
  useGridView,
  useLimitsState,
  useQueryState,
} from "../react/query-grid-hooks.ts";
import { DataGrid, type DataGridProps } from "../ui/data-grid.tsx";

function loadSession() {
  return import("./edit-session.tsx");
}

// The editors, the keys, the edit bar and the prompt are one chunk, fetched when Edit mode first turns on.
const EditSession = lazy(async () => {
  const session = await loadSession();
  return { default: session.EditSession };
});

function preloadSession(): void {
  void loadSession();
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

export function EditButton() {
  const messages = useMessages();
  const editing = useEditMode();
  const canEdit = useCanEdit();
  const grouped = useQueryState().group.length > 0;
  const { setEdit } = useQueryGridActions();
  if (editing || !canEdit) {
    return null;
  }
  return (
    <Button
      className="qg-edit-start"
      data-edit-start
      disabled={grouped}
      focusableWhenDisabled
      title={grouped ? messages.editHeldGrouped : undefined}
      onPointerEnter={preloadSession}
      onFocus={preloadSession}
      onClick={() => setEdit(true)}
    >
      <PencilIcon />
      {messages.editStart}
    </Button>
  );
}

interface SessionSlotProps {
  onReady: (editing: GridEditing | null) => void;
}

function SessionSlot({ onReady }: SessionSlotProps) {
  if (!useIsEditing()) {
    return null;
  }
  return (
    <Suspense fallback={null}>
      <EditSession onReady={onReady} />
    </Suspense>
  );
}

export interface EditableDataGridProps extends Omit<DataGridProps, "editing"> {
  children?: ReactNode;
}

interface EditableGridProps extends EditableDataGridProps {
  editing: GridEditing | null;
}

function EditableGrid({ children, ...props }: EditableGridProps) {
  if (children === undefined) {
    return <DataGrid {...props} />;
  }
  return <DataGrid.Root {...props}>{children}</DataGrid.Root>;
}

// The grid stays the same element in and out of Edit mode, so the scroll position and the selected cell carry over.
export function EditableDataGrid(props: EditableDataGridProps) {
  const [editing, setEditing] = useState<GridEditing | null>(null);
  return (
    <div
      className="qg-editable"
      data-part="editable-grid"
      style={FILL_COLUMN_STYLE}
    >
      <SessionSlot onReady={setEditing} />
      <EditableGrid {...props} editing={editing} />
    </div>
  );
}
