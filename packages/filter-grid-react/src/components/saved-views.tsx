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

import type { ViewNameProblem } from "@kikstart/filter-grid";

import { BookmarkIcon, PencilIcon, TrashIcon } from "./icons.tsx";
import { useMessages } from "./messages.tsx";

export interface SavedViewItem {
  id: string;
  name: string;
}

type NameResult = ViewNameProblem | null | Promise<ViewNameProblem | null>;

export interface SavedViewsProps {
  views: SavedViewItem[];
  appliedId: string | null;
  modified: boolean;
  onSave: (name: string) => NameResult;
  onApply: (id: string) => void;
  onRename: (id: string, name: string) => NameResult;
  onDelete: (id: string) => void;
  onSaveOver: (id: string) => void;
  applyReason?: string | null;
}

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
  const messages = useMessages();
  if (!problem) {
    return null;
  }
  return (
    <p className="qg-saved-views-problem" role="alert">
      <bdi>{messages.viewNameProblems[problem]}</bdi>
    </p>
  );
}

interface CancelProps {
  onCancel?: () => void;
}

function CancelButton({ onCancel }: CancelProps) {
  const messages = useMessages();
  if (!onCancel) {
    return null;
  }
  return (
    <Button type="button" data-view-cancel onClick={onCancel}>
      <bdi>{messages.cancelRename}</bdi>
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
  const messages = useMessages();
  const [renaming, setRenaming] = useState(false);
  if (renaming) {
    return (
      <li className="qg-saved-view" data-saved-view={view.name}>
        <NameForm
          className="qg-saved-view-rename"
          label={messages.renameView({ name: view.name })}
          initial={view.name}
          submitLabel={messages.saveView}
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
      <Button
        className="qg-saved-view-apply"
        aria-pressed={applied}
        aria-description={applyReason ?? undefined}
        data-view-apply
        disabled={applyReason !== null}
        focusableWhenDisabled
        onClick={() => onApply(view.id)}
      >
        <bdi>{view.name}</bdi>
      </Button>
      <Button
        className="qg-pin"
        aria-label={messages.renameView({ name: view.name })}
        data-view-rename
        onClick={() => setRenaming(true)}
      >
        <PencilIcon size={12} />
      </Button>
      <Button
        className="qg-pin"
        aria-label={messages.deleteView({ name: view.name })}
        data-view-delete
        onClick={() => onDelete(view.id)}
      >
        <TrashIcon size={12} />
      </Button>
    </li>
  );
}

interface ViewListProps {
  views: SavedViewItem[];
  appliedId: string | null;
  applyReason: string | null;
  onApply: (id: string) => void;
  onRename: (id: string, name: string) => NameResult;
  onDelete: (id: string) => void;
}

function ViewList({
  views,
  appliedId,
  applyReason,
  onApply,
  onRename,
  onDelete,
}: ViewListProps) {
  const messages = useMessages();
  if (views.length === 0) {
    return (
      <p className="qg-saved-views-empty">
        <bdi>{messages.noSavedViews}</bdi>
      </p>
    );
  }
  return (
    <ul className="qg-saved-views-list">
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
  applied: SavedViewItem | null;
  modified: boolean;
  onSaveOver: (id: string) => void;
}

function SaveOverButton({ applied, modified, onSaveOver }: SaveOverProps) {
  const messages = useMessages();
  if (!applied || !modified) {
    return null;
  }
  return (
    <Button data-view-save-over onClick={() => onSaveOver(applied.id)}>
      <bdi>{messages.saveOverView({ name: applied.name })}</bdi>
    </Button>
  );
}

interface TriggerLabelProps {
  applied: SavedViewItem | null;
  modified: boolean;
}

interface ModifiedBadgeProps {
  modified: boolean;
}

function ModifiedBadge({ modified }: ModifiedBadgeProps) {
  const messages = useMessages();
  if (!modified) {
    return null;
  }
  return (
    <span className="qg-badge" data-tone="warning" data-view-modified>
      <bdi>{messages.viewModified}</bdi>
    </span>
  );
}

function TriggerLabel({ applied, modified }: TriggerLabelProps) {
  const messages = useMessages();
  if (!applied) {
    return <bdi>{messages.savedViews}</bdi>;
  }
  return (
    <>
      <bdi>{messages.savedViews}</bdi>
      <bdi className="qg-saved-views-applied" data-view-applied>
        {applied.name}
      </bdi>
      <ModifiedBadge modified={modified} />
    </>
  );
}

export function SavedViews({
  views,
  appliedId,
  modified,
  onSave,
  onApply,
  onRename,
  onDelete,
  onSaveOver,
  applyReason = null,
}: SavedViewsProps) {
  const messages = useMessages();
  const applied = views.find((view) => view.id === appliedId) ?? null;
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
        <PopoverTitle>
          <bdi>{messages.savedViews}</bdi>
        </PopoverTitle>
        <ViewList
          views={views}
          appliedId={appliedId}
          applyReason={applyReason}
          onApply={onApply}
          onRename={onRename}
          onDelete={onDelete}
        />
        <SaveOverButton
          applied={applied}
          modified={modified}
          onSaveOver={onSaveOver}
        />
        <NameForm
          className="qg-saved-views-save"
          label={messages.saveViewAs}
          initial=""
          submitLabel={messages.saveView}
          onSubmit={onSave}
        />
      </PopoverContent>
    </Popover>
  );
}
