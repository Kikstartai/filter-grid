"use client";

import { Button } from "@ui-sdk/react/button";
import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover";

import {
  defaultColumns,
  listGridFilters,
  patchColumn,
  type BaseFieldDef,
  type ColumnState,
} from "@kikstart/filter-grid";

import { useFilterGridMeta } from "../provider/filter-grid-context.tsx";
import { useColumns } from "../provider/filter-grid-hooks.ts";
import { ColumnsIcon, PinIcon } from "./icons.tsx";
import { useFormat } from "./messages.tsx";

interface ColumnsPopoverProps {
  filterableFields: string[];
}

interface ColumnToggleProps {
  column: ColumnState;
  label: string;
  field: BaseFieldDef | null;
  filterable: boolean;
  onPatch: (key: string, patch: Partial<ColumnState>) => void;
}

interface ColumnMarksProps {
  field: BaseFieldDef | null;
  filterable: boolean;
}

export function ColumnMarks({ field, filterable }: ColumnMarksProps) {
  const format = useFormat();
  if (!field || (!field.sortable && !filterable)) {
    return null;
  }
  return (
    <span className="qg-column-marks qg-muted">
      {field.sortable ? (
        <bdi data-column-mark="sortable">{format("column-sortable")}</bdi>
      ) : null}
      {filterable ? (
        <bdi data-column-mark="filterable">{format("column-filterable")}</bdi>
      ) : null}
    </span>
  );
}

function ColumnToggle({
  column,
  label,
  field,
  filterable,
  onPatch,
}: ColumnToggleProps) {
  const format = useFormat();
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
      <ColumnMarks field={field} filterable={filterable} />
      <Button
        className="qg-pin"
        aria-label={format("pin-column", { label })}
        aria-pressed={column.pinned}
        data-column-pin={column.key}
        onClick={() => onPatch(column.key, { pinned: !column.pinned })}
      >
        <PinIcon size={12} />
      </Button>
    </div>
  );
}

export function ColumnsMenu() {
  const { def } = useFilterGridMeta();
  return (
    <ColumnsPopover
      filterableFields={listGridFilters(def).map((filter) => filter.field)}
    />
  );
}

export function ColumnsPopover({ filterableFields }: ColumnsPopoverProps) {
  const format = useFormat();
  const { def } = useFilterGridMeta();
  const { state: columns, store } = useColumns();
  const fields = def.fields;
  const onColumnsChange = store.setColumns;
  const fieldOf = (key: string) =>
    fields.find((field) => field.key === key) ?? null;
  return (
    <Popover>
      <PopoverTrigger data-part="columns-menu-trigger">
        <ColumnsIcon />
        {format("columns")}
      </PopoverTrigger>
      <PopoverContent
        className="qg-columns-menu"
        align="end"
        data-part="columns-menu"
      >
        <PopoverTitle>{format("columns")}</PopoverTitle>
        <div className="qg-columns-list">
          {columns.map((column) => (
            <ColumnToggle
              key={column.key}
              column={column}
              label={fieldOf(column.key)?.label ?? column.key}
              field={fieldOf(column.key)}
              filterable={filterableFields.includes(column.key)}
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
          {format("reset-columns")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
