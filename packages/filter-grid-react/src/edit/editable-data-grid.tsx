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

import {
  reloadSummaries,
  resolveEditAvailability,
  type EditAvailability,
  type QueryState,
} from "@kikstart/filter-grid";
import type { Format } from "@kikstart/filter-grid/messages";

import { GridEditContext, type GridEditing } from "../ui/grid-edit.ts";
import { PencilIcon } from "../ui/icons.tsx";
import { useFormat } from "../ui/messages.tsx";
import { FILL_COLUMN_STYLE } from "../ui/part-props.ts";
import { useStoreValue } from "../ui/use-store-value.ts";
import {
  useFilterGridActions,
  useFilterGridMeta,
  useFilterGridState,
} from "../provider/filter-grid-context.tsx";
import {
  useEditMode,
  useGridDisplay,
  useQueryState,
} from "../provider/filter-grid-hooks.ts";
import { DataGrid, type DataGridProps } from "../ui/data-grid.tsx";
import { createLazyModule } from "./lazy-module.ts";
import { useEditable, useEditSettings } from "./use-edit-settings.ts";

type EditingModule = typeof import("./session/index.ts");

interface OpenSession {
  module: EditingModule;
  session: ReturnType<EditingModule["createEditSession"]>;
  parts: ReturnType<EditingModule["createGridEditParts"]>;
}

type EditModeState =
  | "unavailable"
  | "grouped"
  | "held"
  | "read"
  | "opening"
  | "failed"
  | "open";

interface EditModeValue {
  state: EditModeState;
  start: () => void;
}

const EditModeContext = createContext<EditModeValue | null>(null);

const editing = createLazyModule<EditingModule>(
  () => import("./session/index.ts"),
);

function useEditAvailability(): EditAvailability {
  const { query } = useFilterGridState();
  const layout = useGridDisplay();
  const editable = useEditable().length > 0;
  return useStoreValue(query.subscribe, () =>
    resolveEditAvailability(
      { query: query.getQuery(), display: layout },
      editable,
    ),
  );
}

function useOpenSession(
  module: EditingModule | null,
  onDiscard: (changes: number) => void,
): OpenSession | null {
  const { def } = useFilterGridMeta();
  const state = useFilterGridState();
  const { query, rows } = state;
  const settings = useEditSettings();
  const [open, setOpen] = useState<OpenSession | null>(null);
  useLayoutEffect(() => {
    open?.session.configure(settings);
  });
  if (module !== null && open === null) {
    const session = module.createEditSession({
      def,
      query,
      rows,
      reloadSummaries: () => reloadSummaries(state),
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
  const format = useFormat();
  if (open === null) {
    return null;
  }
  return {
    ...open.parts,
    readOnly: open.module.listReadOnlyReasons(def.fields, editable, format),
  };
}

interface ModeInput {
  availability: EditAvailability;
  held: boolean;
  editing: boolean;
  open: boolean;
  failed: boolean;
  pressed: boolean;
}

function resolveModeState(input: ModeInput): EditModeState {
  if (input.availability !== "available") {
    return input.availability;
  }
  if (input.open) {
    return "open";
  }
  if (input.held) {
    return "held";
  }
  if (input.failed && !input.pressed) {
    return "failed";
  }
  return input.editing || input.pressed ? "opening" : "read";
}

function resolveButtonTitle(
  state: EditModeState,
  format: Format,
): string | undefined {
  if (state === "grouped") {
    return format("edit-unavailable-grouped");
  }
  if (state === "held") {
    return format("edit-unavailable-row-panel");
  }
  return state === "failed" ? format("edit-load-failed") : undefined;
}

export function EditButton() {
  const format = useFormat();
  const mode = use(EditModeContext);
  if (mode === null || mode.state === "unavailable" || mode.state === "open") {
    return null;
  }
  const { state } = mode;
  return (
    <Button
      className="fg-edit-start"
      data-edit-start
      disabled={state === "grouped" || state === "held" || state === "opening"}
      focusableWhenDisabled
      aria-busy={state === "opening" || undefined}
      title={resolveButtonTitle(state, format)}
      onPointerEnter={editing.preload}
      onFocus={editing.preload}
      onClick={mode.start}
    >
      <PencilIcon />
      {format("edit-start")}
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
  const format = useFormat();
  const query = useQueryState();
  if (discarded.query !== query) {
    return null;
  }
  return (
    <p className="fg-notice" role="status" data-part="edit-discarded">
      <bdi>{format("edit-discarded", { count: discarded.changes })}</bdi>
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
  const format = useFormat();
  const { setEdit } = useFilterGridActions();
  const availability = useEditAvailability();
  const editMode = useEditMode();
  const { module, failed } = useStoreValue(
    editing.state.subscribe,
    editing.state.get,
  );
  const [pressed, startTransition] = useTransition();
  const { query, rowPanel } = useFilterGridState();
  const [discarded, setDiscarded] = useState<Discarded | null>(null);
  const [wasEditing, setWasEditing] = useState(editMode);
  if (editMode !== wasEditing) {
    setWasEditing(editMode);
    if (editMode) {
      setDiscarded(null);
    }
  }
  const held = useStoreValue(rowPanel.subscribe, () => rowPanel.get().holding);
  const open = useOpenSession(editMode ? module : null, (changes) =>
    setDiscarded({ changes, query: query.getQuery() }),
  );
  const grid = useGridEditing(open);
  const mode: EditModeValue = {
    state: resolveModeState({
      availability,
      held,
      editing: editMode,
      open: open !== null,
      failed,
      pressed,
    }),
    start: () =>
      startTransition(async () => {
        if ((await editing.load()) === null) {
          announce(format("edit-load-failed"));
          return;
        }
        setEdit(true);
      }),
  };
  useEffect(() => {
    if (editMode && module === null && !failed) {
      void editing.load();
    }
  }, [editMode, module, failed]);
  return (
    <EditModeContext value={mode}>
      <div
        className="fg-editable"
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
