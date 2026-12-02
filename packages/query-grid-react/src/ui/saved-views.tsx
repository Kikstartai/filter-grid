"use client";

import { SavedViews as BaseSavedViews } from "../components/saved-views.tsx";
import { useQueryGridActions } from "../react/query-grid-context.tsx";
import { useEditLock, useSavedViews } from "../react/query-grid-hooks.ts";

export function SavedViews() {
  const { saveView, applyView, renameView, deleteView, saveOverView } =
    useQueryGridActions();
  const { views, applied, modified } = useSavedViews();
  return (
    <BaseSavedViews
      views={views}
      appliedId={applied?.id ?? null}
      modified={modified}
      onSave={saveView}
      onApply={(id) => void applyView(id)}
      onRename={renameView}
      onDelete={(id) => void deleteView(id)}
      onSaveOver={(id) => void saveOverView(id)}
      applyReason={useEditLock()}
    />
  );
}
