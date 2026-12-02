"use client";

import { Button } from "@ui-sdk/react/button";
import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover";

import type { BaseFieldDef } from "@kikstart/filter-grid";

import {
  defaultColumns,
  patchColumn,
  type ColumnState,
} from "./column-state.ts";
import { ColumnsIcon, PinIcon } from "./icons.tsx";
import { useMessages } from "./messages.tsx";

export interface ColumnsMenuProps {
  fields: BaseFieldDef[];
  columns: ColumnState[];
  onColumnsChange: (columns: ColumnState[]) => void;
}

interface ColumnToggleProps {
  column: ColumnState;
  label: string;
  field: BaseFieldDef | null;
  onPatch: (key: string, patch: Partial<ColumnState>) => void;
}

export function ColumnMarks({ field }: { field: BaseFieldDef | null }) {
  const messages = useMessages();
  if (!field?.sortable && !field?.filterable) {
    return null;
  }
  return (
    <span className="qg-column-marks qg-muted">
      {field.sortable ? (
        <bdi data-column-mark="sortable">{messages.columnSortable}</bdi>
      ) : null}
      {field.filterable ? (
        <bdi data-column-mark="filterable">{messages.columnFilterable}</bdi>
      ) : null}
    </span>
  );
}

function ColumnToggle({ column, label, field, onPatch }: ColumnToggleProps) {
  const messages = useMessages();
  return (
    <div className="qg-column-row" data-column={column.key}>
      <label className="qg-check-label">
        <Checkbox
          checked={column.visible}
          data-column-toggle={column.key}
          onCheckedChange={(checked: boolean | "indeterminate") =>
            onPatch(column.key, { visible: checked === true })
          }
        >
          <CheckboxIndicator />
        </Checkbox>
        {label}
      </label>
      <ColumnMarks field={field} />
      <Button
        className="qg-pin"
        aria-label={messages.pinColumn({ label })}
        aria-pressed={column.pinned}
        data-column-pin={column.key}
        onClick={() => onPatch(column.key, { pinned: !column.pinned })}
      >
        <PinIcon size={12} />
      </Button>
    </div>
  );
}

export function ColumnsMenu({
  fields,
  columns,
  onColumnsChange,
}: ColumnsMenuProps) {
  const messages = useMessages();
  const fieldOf = (key: string) =>
    fields.find((field) => field.key === key) ?? null;
  return (
    <Popover>
      <PopoverTrigger data-part="columns-menu-trigger">
        <ColumnsIcon />
        {messages.columns}
      </PopoverTrigger>
      <PopoverContent
        className="qg-columns-menu"
        align="end"
        data-part="columns-menu"
      >
        <PopoverTitle>{messages.columns}</PopoverTitle>
        <div className="qg-columns-list">
          {columns.map((column) => (
            <ColumnToggle
              key={column.key}
              column={column}
              label={fieldOf(column.key)?.label ?? column.key}
              field={fieldOf(column.key)}
              onPatch={(key, patch) =>
                onColumnsChange(patchColumn(columns, key, patch))
              }
            />
          ))}
        </div>
        <Button
          data-columns-reset
          onClick={() => onColumnsChange(defaultColumns(fields))}
        >
          {messages.resetColumns}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
