"use client";

import { SavedViews as BaseSavedViews } from "../components/saved-views.tsx";
import { useFilterGridActions } from "../provider/filter-grid-context.tsx";
import { useEditLock, useSavedViews } from "../provider/filter-grid-hooks.ts";

export function SavedViews() {
  const { saveView, applyView, renameView, deleteView, saveOverView } =
    useFilterGridActions();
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
