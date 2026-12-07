"use client";

import { useState, type FormEvent } from "react";

import { getField, toProblem, type GridRow } from "@kikstart/filter-grid";
import {
  useFilterGridActions,
  useFormatGridProblem,
} from "@kikstart/filter-grid-react";
import { Button } from "@ui-sdk/react/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import {
  NumberInput,
  NumberInputControl,
  NumberInputGroup,
} from "@ui-sdk/react/number-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";

import { EDITING_GRID_DEF, EDITING_STATUSES } from "../editing-grid-def";
import { TASK_FORM_MESSAGES } from "../editing-messages";
import {
  useEditingSource,
  writeTask,
  type TaskDraft,
} from "../editing-provider";

export interface TaskFormTarget {
  row: GridRow | null;
}

interface TaskFormProps {
  target: TaskFormTarget | null;
  onClose: () => void;
}

function labelOf(key: string): string {
  return getField(EDITING_GRID_DEF, key)?.label ?? key;
}

function readDraft(data: FormData): TaskDraft {
  return {
    title: String(data.get("title") ?? ""),
    owner: String(data.get("owner") ?? ""),
    status: String(data.get("status") ?? "draft"),
    points: Number(data.get("points") ?? 1),
  };
}

interface TaskFormFailureProps {
  text: string | null;
}

function TaskFormFailure({ text }: TaskFormFailureProps) {
  if (text === null) {
    return null;
  }
  return (
    <p role="alert" data-task-form-error>
      <bdi>{text}</bdi>
    </p>
  );
}

export function TaskForm({ target, onClose }: TaskFormProps) {
  const source = useEditingSource();
  const { refresh, patchRows } = useFilterGridActions();
  const formatGridProblem = useFormatGridProblem();
  const [shown, setShown] = useState(target);
  const [failure, setFailure] = useState<string | null>(null);
  // The closing dialog keeps the task it showed, so its title does not switch to New task on the way out.
  if (target !== null && target !== shown) {
    setShown(target);
    setFailure(null);
  }
  const row = shown?.row ?? null;

  const save = async (draft: TaskDraft) => {
    try {
      const written = await writeTask(source, draft, row);
      if (row) {
        patchRows([written]);
      } else {
        refresh();
      }
      onClose();
    } catch (error) {
      setFailure(formatGridProblem(toProblem(error)));
    }
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void save(readDraft(new FormData(event.currentTarget)));
  };

  return (
    <Dialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogBackdrop />
      <DialogContent data-task-form={row ? "edit" : "new"}>
        <div data-slot="stack">
          <DialogTitle>
            {row ? TASK_FORM_MESSAGES.editTitle : TASK_FORM_MESSAGES.newTitle}
          </DialogTitle>
          <DialogDescription>
            {TASK_FORM_MESSAGES.description}
          </DialogDescription>
        </div>
        <form data-slot="stack" onSubmit={onSubmit}>
          <Field>
            <FieldLabel>{labelOf("title")}</FieldLabel>
            <Input
              name="title"
              required
              defaultValue={String(row?.title ?? "")}
            />
          </Field>
          <Field>
            <FieldLabel>{labelOf("owner")}</FieldLabel>
            <Input
              name="owner"
              required
              defaultValue={String(row?.owner ?? "")}
            />
          </Field>
          <Field>
            <FieldLabel>{labelOf("status")}</FieldLabel>
            <Select
              name="status"
              items={EDITING_STATUSES}
              defaultValue={String(row?.status ?? "draft")}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EDITING_STATUSES.map((status) => (
                  <SelectItem key={status.value} value={status.value}>
                    {status.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel>{labelOf("points")}</FieldLabel>
            <NumberInput
              name="points"
              min={1}
              max={99}
              step={1}
              defaultValue={Number(row?.points ?? 1)}
            >
              <NumberInputGroup>
                <NumberInputControl />
              </NumberInputGroup>
            </NumberInput>
          </Field>
          <TaskFormFailure text={failure} />
          <div data-slot="row">
            <DialogClose>{TASK_FORM_MESSAGES.cancel}</DialogClose>
            <Button type="submit" data-variant="solid" data-task-save>
              {TASK_FORM_MESSAGES.save}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
