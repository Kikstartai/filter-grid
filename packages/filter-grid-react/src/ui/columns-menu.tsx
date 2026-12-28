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
  listOfferedSorts,
  patchColumn,
  VIEW_TYPES,
  type ColumnState,
} from "@kikstart/filter-grid";

import { useFilterGridMeta } from "../provider/filter-grid-context.tsx";
import {
  useCapabilities,
  useColumns,
  useGridViewType,
} from "../provider/filter-grid-hooks.ts";
import { useOfferedFilters } from "./field-filter.tsx";
import { ColumnsIcon, PinIcon } from "./icons.tsx";
import { useFormat } from "./messages.tsx";

interface ColumnToggleProps {
  column: ColumnState;
  label: string;
  sortable: boolean;
  filterable: boolean;
  onPatch: (key: string, patch: Partial<ColumnState>) => void;
}

interface ColumnMarksProps {
  sortable: boolean;
  filterable: boolean;
}

export function ColumnMarks({ sortable, filterable }: ColumnMarksProps) {
  const format = useFormat();
  if (!sortable && !filterable) {
    return null;
  }
  return (
    <span className="fg-column-marks fg-muted">
      {sortable ? (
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
  sortable,
  filterable,
  onPatch,
}: ColumnToggleProps) {
  const format = useFormat();
  return (
    <div className="fg-column-row" data-column={column.key}>
      <label className="fg-check-label">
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
      <ColumnMarks sortable={sortable} filterable={filterable} />
      <Button
        className="fg-pin"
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
  const viewType = useGridViewType();
  if (!VIEW_TYPES[viewType].columns) {
    return null;
  }
  return <ColumnsPopover />;
}

function ColumnsPopover() {
  const filterableFields = Object.keys(useOfferedFilters());
  const format = useFormat();
  const { def } = useFilterGridMeta();
  const sortable = new Set(
    listOfferedSorts(def, useCapabilities()).map((field) => field.key),
  );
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
        className="fg-columns-menu"
        align="end"
        data-part="columns-menu"
      >
        <PopoverTitle>{format("columns")}</PopoverTitle>
        <div className="fg-columns-list">
          {columns.map((column) => (
            <ColumnToggle
              key={column.key}
              column={column}
              label={fieldOf(column.key)?.label ?? column.key}
              sortable={sortable.has(column.key)}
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
