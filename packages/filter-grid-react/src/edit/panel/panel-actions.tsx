"use client";

import { Button } from "@ui-sdk/react/button";
import { use, useEffect, useRef } from "react";

import {
  resolveRowUnavailableReason,
  type RowEdit,
} from "@kikstart/filter-grid/edit";

import { useFormat } from "../../ui/messages.tsx";
import type { PanelEditActionsProps } from "../../ui/row-panel-edit.ts";
import { useStoreValue } from "../../ui/use-store-value.ts";
import { UnsavedPrompt } from "../components/unsaved-prompt.tsx";
import { PanelEditStateContext } from "../panel-edit-state.ts";
import { useEditLimit } from "../use-edit-settings.ts";

interface EditingActionsProps {
  session: RowEdit;
}

function usePanelFocus() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const aside = ref.current?.closest<HTMLElement>(".qg-row-panel") ?? null;
    aside?.querySelector<HTMLElement>("[data-panel-editor]")?.focus();
    // Leaving edit takes the focused editor or button away, so focus goes to the panel's Edit button instead of the page.
    return () => {
      queueMicrotask(() => {
        const lost =
          document.activeElement === null ||
          document.activeElement === document.body;
        if (lost && aside?.isConnected) {
          const edit = aside.querySelector<HTMLElement>(
            '[data-row-panel="edit"]',
          );
          (edit ?? aside).focus();
        }
      });
    };
  }, []);
  return ref;
}

function EditingActions({ session }: EditingActionsProps) {
  const format = useFormat();
  const editLimit = useEditLimit();
  const status = useStoreValue(session.status.subscribe, session.status.get);
  const summary = useStoreValue(
    session.drafts.subscribe,
    session.drafts.getSummary,
  );
  const ref = usePanelFocus();
  const unavailable = resolveRowUnavailableReason(summary, editLimit, format);
  const reason = status.typing === null ? unavailable : null;
  return (
    <div
      ref={ref}
      className="qg-row-panel-edit-actions"
      data-part="row-panel-edit-actions"
    >
      <Button
        data-row-panel="cancel"
        disabled={status.saving}
        onClick={session.cancel}
      >
        <bdi>{format("edit-cancel")}</bdi>
      </Button>
      <Button
        data-variant="solid"
        data-row-panel="save"
        disabled={status.saving || reason !== null}
        focusableWhenDisabled
        aria-busy={status.saving || undefined}
        title={reason ?? undefined}
        onClick={() => void session.save()}
      >
        <bdi>{format(status.saving ? "edit-saving" : "edit-save")}</bdi>
      </Button>
      <UnsavedPrompt
        open={status.prompt !== null}
        changes={summary.changes}
        unavailableReason={unavailable}
        onAnswer={(answer) => void session.answerPrompt(answer)}
      />
    </div>
  );
}

export function PanelEditActions(_props: PanelEditActionsProps) {
  const session = use(PanelEditStateContext)?.session ?? null;
  if (session === null) {
    return null;
  }
  return <EditingActions session={session} />;
}
