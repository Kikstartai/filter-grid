"use client";

import { useState, type FormEvent } from "react";

import { Button } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover";

import type { PresetViewDef, ViewNameProblem } from "@kikstart/filter-grid";

import { useFilterGridActions } from "../provider/filter-grid-context.tsx";
import {
  useEditLock,
  useSavedViews,
  type AppliedViewItem,
} from "../provider/filter-grid-hooks.ts";
import { BookmarkIcon, PencilIcon, TrashIcon } from "./icons.tsx";
import { ignoreFailure } from "./ignore-failure.ts";
import { useFormat, useFormatProblem } from "./messages.tsx";

interface SavedViewItem {
  id: string;
  name: string;
}

type NameResult = ViewNameProblem | null | Promise<ViewNameProblem | null>;

interface NameFormProps {
  className: string;
  label: string;
  initial: string;
  submitLabel: string;
  onSubmit: (name: string) => NameResult;
  onCancel?: () => void;
}

interface ProblemProps {
  problem: ViewNameProblem | null;
}

function NameProblem({ problem }: ProblemProps) {
  const formatProblem = useFormatProblem();
  if (!problem) {
    return null;
  }
  return (
    <p className="qg-saved-views-problem" role="alert">
      <bdi>{formatProblem({ code: problem, params: {} })}</bdi>
    </p>
  );
}

interface CancelProps {
  onCancel?: () => void;
}

function CancelButton({ onCancel }: CancelProps) {
  const format = useFormat();
  if (!onCancel) {
    return null;
  }
  return (
    <Button type="button" data-view-cancel onClick={onCancel}>
      <bdi>{format("cancel-rename")}</bdi>
    </Button>
  );
}

function NameForm({
  className,
  label,
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: NameFormProps) {
  const [name, setName] = useState(initial);
  const [problem, setProblem] = useState<ViewNameProblem | null>(null);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // A store that cannot be written keeps the typed name, so the user can try again.
    const result = await Promise.resolve(onSubmit(name)).catch(() => undefined);
    if (result === undefined) {
      return;
    }
    setProblem(result);
    if (!result) {
      setName(initial);
    }
  };
  return (
    <form className={className} onSubmit={(event) => void submit(event)}>
      <div className="qg-saved-views-name">
        <Input
          aria-label={label}
          aria-invalid={problem ? true : undefined}
          data-view-name
          value={name}
          onValueChange={(value: string) => {
            setName(value);
            setProblem(null);
          }}
        />
        <Button type="submit" data-view-submit>
          <bdi>{submitLabel}</bdi>
        </Button>
        <CancelButton onCancel={onCancel} />
      </div>
      <NameProblem problem={problem} />
    </form>
  );
}

interface ViewApplyButtonProps {
  name: string;
  applied: boolean;
  applyReason: string | null;
  onApply: () => void;
  "data-view-apply"?: boolean;
  "data-preset-apply"?: boolean;
}

function ViewApplyButton({
  name,
  applied,
  applyReason,
  onApply,
  ...data
}: ViewApplyButtonProps) {
  return (
    <Button
      className="qg-saved-view-apply"
      aria-pressed={applied}
      aria-description={applyReason ?? undefined}
      disabled={applyReason !== null}
      focusableWhenDisabled
      onClick={onApply}
      {...data}
    >
      <bdi>{name}</bdi>
    </Button>
  );
}

interface ViewRowProps {
  view: SavedViewItem;
  applied: boolean;
  applyReason: string | null;
  onApply: (id: string) => void;
  onRename: (id: string, name: string) => NameResult;
  onDelete: (id: string) => void;
}

function ViewRow({
  view,
  applied,
  applyReason,
  onApply,
  onRename,
  onDelete,
}: ViewRowProps) {
  const format = useFormat();
  const [renaming, setRenaming] = useState(false);
  if (renaming) {
    return (
      <li className="qg-saved-view" data-saved-view={view.name}>
        <NameForm
          className="qg-saved-view-rename"
          label={format("rename-view", { name: view.name })}
          initial={view.name}
          submitLabel={format("save-view")}
          onSubmit={async (name) => {
            const problem = await onRename(view.id, name);
            if (!problem) {
              setRenaming(false);
            }
            return problem;
          }}
          onCancel={() => setRenaming(false)}
        />
      </li>
    );
  }
  return (
    <li className="qg-saved-view" data-saved-view={view.name}>
      <ViewApplyButton
        name={view.name}
        applied={applied}
        applyReason={applyReason}
        onApply={() => onApply(view.id)}
        data-view-apply
      />
      <Button
        className="qg-pin"
        aria-label={format("rename-view", { name: view.name })}
        data-view-rename
        onClick={() => setRenaming(true)}
      >
        <PencilIcon size={12} />
      </Button>
      <Button
        className="qg-pin"
        aria-label={format("delete-view", { name: view.name })}
        data-view-delete
        onClick={() => onDelete(view.id)}
      >
        <TrashIcon size={12} />
      </Button>
    </li>
  );
}

interface PresetRowProps {
  preset: PresetViewDef;
  applied: boolean;
  applyReason: string | null;
  onApply: (id: string) => void;
}

function PresetRow({ preset, applied, applyReason, onApply }: PresetRowProps) {
  return (
    <li className="qg-saved-view" data-preset-view={preset.label}>
      <ViewApplyButton
        name={preset.label}
        applied={applied}
        applyReason={applyReason}
        onApply={() => onApply(preset.id)}
        data-preset-apply
      />
    </li>
  );
}

interface PresetListProps {
  presets: PresetViewDef[];
  appliedId: string | null;
  applyReason: string | null;
  onApply: (id: string) => void;
}

function PresetList({
  presets,
  appliedId,
  applyReason,
  onApply,
}: PresetListProps) {
  const format = useFormat();
  if (presets.length === 0) {
    return null;
  }
  return (
    <ul
      className="qg-saved-views-list qg-preset-views"
      aria-label={format("preset-views")}
    >
      {presets.map((preset) => (
        <PresetRow
          key={preset.id}
          preset={preset}
          applied={preset.id === appliedId}
          applyReason={applyReason}
          onApply={onApply}
        />
      ))}
    </ul>
  );
}

interface ViewListProps {
  views: SavedViewItem[];
  hasPresets: boolean;
  appliedId: string | null;
  applyReason: string | null;
  onApply: (id: string) => void;
  onRename: (id: string, name: string) => NameResult;
  onDelete: (id: string) => void;
}

function ViewList({
  views,
  hasPresets,
  appliedId,
  applyReason,
  onApply,
  onRename,
  onDelete,
}: ViewListProps) {
  const format = useFormat();
  if (views.length === 0 && hasPresets) {
    return null;
  }
  if (views.length === 0) {
    return (
      <p className="qg-saved-views-empty">
        <bdi>{format("no-saved-views")}</bdi>
      </p>
    );
  }
  return (
    <ul className="qg-saved-views-list" aria-label={format("saved-view-list")}>
      {views.map((view) => (
        <ViewRow
          key={view.id}
          view={view}
          applied={view.id === appliedId}
          applyReason={applyReason}
          onApply={onApply}
          onRename={onRename}
          onDelete={onDelete}
        />
      ))}
    </ul>
  );
}

interface SaveOverProps {
  applied: AppliedViewItem | null;
  modified: boolean;
  onSaveOver: (id: string) => void;
}

function SaveOverButton({ applied, modified, onSaveOver }: SaveOverProps) {
  const format = useFormat();
  if (applied?.type !== "saved" || !modified) {
    return null;
  }
  return (
    <Button data-view-save-over onClick={() => onSaveOver(applied.id)}>
      <bdi>{format("save-over-view", { name: applied.name })}</bdi>
    </Button>
  );
}

interface TriggerLabelProps {
  applied: AppliedViewItem | null;
  modified: boolean;
}

interface ModifiedBadgeProps {
  modified: boolean;
}

function ModifiedBadge({ modified }: ModifiedBadgeProps) {
  const format = useFormat();
  if (!modified) {
    return null;
  }
  return (
    <span className="qg-badge" data-tone="warning" data-view-modified>
      <bdi>{format("view-modified")}</bdi>
    </span>
  );
}

function TriggerLabel({ applied, modified }: TriggerLabelProps) {
  const format = useFormat();
  if (!applied) {
    return <bdi>{format("saved-views")}</bdi>;
  }
  return (
    <>
      <bdi>{format("saved-views")}</bdi>
      <bdi className="qg-saved-views-applied" data-view-applied>
        {applied.name}
      </bdi>
      <ModifiedBadge modified={modified} />
    </>
  );
}

function getAppliedId(
  applied: AppliedViewItem | null,
  type: AppliedViewItem["type"],
): string | null {
  return applied?.type === type ? applied.id : null;
}

export function SavedViewsPanel() {
  const format = useFormat();
  const {
    saveView,
    applyView,
    applyPresetView,
    renameView,
    deleteView,
    saveOverView,
  } = useFilterGridActions();
  const { presets, views, applied, modified } = useSavedViews();
  const applyReason = useEditLock();
  return (
    <>
      <PopoverTitle>
        <bdi>{format("saved-views")}</bdi>
      </PopoverTitle>
      <PresetList
        presets={presets}
        appliedId={getAppliedId(applied, "preset")}
        applyReason={applyReason}
        onApply={(id) => void applyPresetView(id).catch(ignoreFailure)}
      />
      <ViewList
        views={views}
        hasPresets={presets.length > 0}
        appliedId={getAppliedId(applied, "saved")}
        applyReason={applyReason}
        onApply={(id) => void applyView(id).catch(ignoreFailure)}
        onRename={renameView}
        onDelete={(id) => void deleteView(id).catch(ignoreFailure)}
      />
      <SaveOverButton
        applied={applied}
        modified={modified}
        onSaveOver={(id) => void saveOverView(id).catch(ignoreFailure)}
      />
      <NameForm
        className="qg-saved-views-save"
        label={format("save-view-as")}
        initial=""
        submitLabel={format("save-view")}
        onSubmit={saveView}
      />
    </>
  );
}

export function SavedViews() {
  const { applied, modified } = useSavedViews();
  return (
    <Popover>
      <PopoverTrigger
        className="qg-saved-views-trigger"
        data-part="saved-views-trigger"
      >
        <BookmarkIcon />
        <TriggerLabel applied={applied} modified={modified} />
      </PopoverTrigger>
      <PopoverContent
        className="qg-saved-views"
        align="end"
        data-part="saved-views"
      >
        <SavedViewsPanel />
      </PopoverContent>
    </Popover>
  );
}
