"use client";

import { announce } from "@ui-sdk/core";
import { Button } from "@ui-sdk/react/button";
import {
  use,
  useEffect,
  useLayoutEffect,
  useState,
  useTransition,
} from "react";

import {
  isFieldEditable,
  listPanelSections,
  reloadSummaries,
} from "@kikstart/filter-grid";
import type { RowEdit } from "@kikstart/filter-grid/edit";

import {
  useFilterGridMeta,
  useFilterGridState,
} from "../provider/filter-grid-context.tsx";
import { PencilIcon } from "../ui/icons.tsx";
import { useFormat } from "../ui/messages.tsx";
import { RowPanel, type RowPanelProps } from "../ui/row-panel.tsx";
import {
  RowPanelEditContext,
  type PanelEditActionsProps,
  type RowPanelEditing,
} from "../ui/row-panel-edit.ts";
import { useStoreValue } from "../ui/use-store-value.ts";
import { createLazyModule } from "./lazy-module.ts";
import {
  PanelEditStateContext,
  type PanelEditMode,
  type PanelEditState,
} from "./panel-edit-state.ts";
import { useEditable, useEditSettings } from "./use-edit-settings.ts";

type PanelModule = typeof import("./panel/index.ts");

const panelEditing = createLazyModule<PanelModule>(
  () => import("./panel/index.ts"),
);

const NO_SESSION = () => () => undefined;

function useCanEditPanel(): boolean {
  const { def } = useFilterGridMeta();
  const editable = useEditable();
  return listPanelSections(def).some((section) =>
    section.fields.some((field) => isFieldEditable(field, editable)),
  );
}

interface PanelEditButtonProps {
  openKey: string;
}

function PanelEditButton({ openKey }: PanelEditButtonProps) {
  const format = useFormat();
  const state = use(PanelEditStateContext);
  if (!state) {
    return null;
  }
  const opening = state.mode === "opening";
  return (
    <Button
      className="fg-row-panel-edit"
      data-row-panel="edit"
      disabled={opening}
      focusableWhenDisabled
      aria-busy={opening || undefined}
      title={state.mode === "failed" ? format("edit-load-failed") : undefined}
      onPointerEnter={state.preload}
      onFocus={state.preload}
      onClick={() => state.start(openKey)}
    >
      <PencilIcon />
      <bdi>{format("edit-start")}</bdi>
    </Button>
  );
}

function PanelActions({ open }: PanelEditActionsProps) {
  if (open.status !== "shown" || open.key === null) {
    return null;
  }
  return <PanelEditButton openKey={open.key} />;
}

function resolvePanelMode(pressed: boolean, failed: boolean): PanelEditMode {
  if (pressed) {
    return "opening";
  }
  return failed ? "failed" : "read";
}

function useRowEditStarter() {
  const { def } = useFilterGridMeta();
  const grid = useFilterGridState();
  const format = useFormat();
  const settings = useEditSettings();
  const [session, setSession] = useState<RowEdit | null>(null);
  const [pressed, startTransition] = useTransition();
  useLayoutEffect(() => {
    session?.configure(settings);
  });
  useEffect(() => session?.listen(), [session]);
  const start = (key: string) =>
    startTransition(async () => {
      const module = await panelEditing.load();
      if (module === null) {
        announce(format("edit-load-failed"));
        return;
      }
      const next =
        session ??
        module.createRowEdit({
          def,
          query: grid.query,
          rows: grid.rows,
          panel: grid.rowPanel,
          reloadSummaries: () => reloadSummaries(grid),
          announce,
          settings,
        });
      next.start(key);
      startTransition(() => setSession(next));
      announce(format("row-panel-edit-start"));
    });
  return { session, pressed, start };
}

function usePanelEditing(): [PanelEditState, RowPanelEditing | null] {
  const { query } = useFilterGridState();
  const canEdit = useCanEditPanel();
  const { module, failed } = useStoreValue(
    panelEditing.state.subscribe,
    panelEditing.state.get,
  );
  const { session, pressed, start } = useRowEditStarter();
  const editingKey = useStoreValue(
    session?.status.subscribe ?? NO_SESSION,
    () => session?.status.get().key ?? null,
  );
  const openKey = useStoreValue(query.subscribe, query.getOpenRow);
  const state: PanelEditState = {
    session,
    mode: resolvePanelMode(pressed, failed),
    start,
    preload: panelEditing.preload,
  };
  if (!canEdit) {
    return [state, null];
  }
  const ready = module !== null && session !== null;
  const editing = ready && editingKey !== null && editingKey === openKey;
  return [
    state,
    {
      Actions: editing ? module.PanelEditActions : PanelActions,
      Notes: ready ? module.PanelNotes : null,
      FieldRow: editing ? module.PanelFieldRow : null,
      onKeyDown: editing
        ? (event) => module.onPanelKeyDown(session, event)
        : null,
    },
  ];
}

export function EditableRowPanel({ children, ...options }: RowPanelProps) {
  const [state, editing] = usePanelEditing();
  return (
    <PanelEditStateContext value={state}>
      <RowPanelEditContext value={editing}>
        <RowPanel {...options}>{children}</RowPanel>
      </RowPanelEditContext>
    </PanelEditStateContext>
  );
}
