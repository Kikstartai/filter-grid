"use client";

import { useState, type FormEvent } from "react";

import { getFieldLabel, type GridRow } from "@kikstart/filter-grid";
import { useFilterGridActions } from "@kikstart/filter-grid-react";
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

interface TaskFormProps {
  row: GridRow | null;
  onClose: () => void;
}

function readDraft(data: FormData): TaskDraft {
  return {
    title: String(data.get("title") ?? ""),
    owner: String(data.get("owner") ?? ""),
    status: String(data.get("status") ?? "draft"),
    points: Number(data.get("points")) || 1,
  };
}

export function TaskForm({ row, onClose }: TaskFormProps) {
  const source = useEditingSource();
  const { refresh, patchRows } = useFilterGridActions();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  const save = async (draft: TaskDraft) => {
    setPending(true);
    setFailed(false);
    try {
      const written = await writeTask(source, draft, row);
      if (row) {
        patchRows([written]);
      } else {
        refresh();
      }
      onClose();
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!pending) {
      void save(readDraft(new FormData(event.currentTarget)));
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) {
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
            <FieldLabel>{getFieldLabel(EDITING_GRID_DEF, "title")}</FieldLabel>
            <Input
              name="title"
              required
              defaultValue={String(row?.title ?? "")}
            />
          </Field>
          <Field>
            <FieldLabel>{getFieldLabel(EDITING_GRID_DEF, "owner")}</FieldLabel>
            <Input
              name="owner"
              required
              defaultValue={String(row?.owner ?? "")}
            />
          </Field>
          <Field>
            <FieldLabel>{getFieldLabel(EDITING_GRID_DEF, "status")}</FieldLabel>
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
            <FieldLabel>{getFieldLabel(EDITING_GRID_DEF, "points")}</FieldLabel>
            <NumberInput
              name="points"
              required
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
          <output className="editing-note" data-task-failed>
            {failed ? TASK_FORM_MESSAGES.saveFailed : ""}
          </output>
          <div data-slot="row">
            <DialogClose>{TASK_FORM_MESSAGES.cancel}</DialogClose>
            <Button
              type="submit"
              data-variant="solid"
              data-task-save
              disabled={pending}
            >
              {TASK_FORM_MESSAGES.save}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
