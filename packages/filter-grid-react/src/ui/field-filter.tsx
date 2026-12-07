"use client";

import {
  Menu,
  MenuContent,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { useState, type ReactNode } from "react";

import {
  convertFilter,
  getFieldFilter,
  getFilterValueType,
  isDateType,
  isFilterOffered,
  isLookupField,
  labelKey,
  listFilterOps,
  listLocalOptions,
  listOfferedFilters,
  resolveFilterField,
  resolveFilterType,
  resolveStartingOp,
  type BaseFieldDef,
  type FieldOption,
  type Filter,
  type FilterOp,
  type GridFilter,
} from "@kikstart/filter-grid";
import {
  formatReason,
  withBooleanOptions,
} from "@kikstart/filter-grid/messages";

import {
  useFilterGridActions,
  useFilterGridMeta,
} from "../provider/filter-grid-context.tsx";
import {
  useAvailability,
  useEditLock,
  useFormatGridProblem,
  useLabelState,
  useQueryState,
} from "../provider/filter-grid-hooks.ts";
import { FieldReason } from "./field-frame.tsx";
import {
  ChoiceEditor,
  DatePresets,
  SliderEditor,
  SwitchEditor,
  ToggleEditor,
} from "./filter-choices.tsx";
import {
  DateOne,
  DatePair,
  LookupFilter,
  NumberOne,
  NumberPair,
  TextOne,
  type EditorProps,
  type LoadOptions,
} from "./filter-editors.tsx";
import type { ControlState } from "./fields.ts";
import { ChevronDownIcon } from "./icons.tsx";
import { formatOpLabel, useFormat } from "./messages.tsx";

interface FilterOpOption {
  op: FilterOp;
  disabled?: boolean;
  reason?: string | null;
}

export interface FieldFilterProps {
  field: BaseFieldDef;
  def?: GridFilter;
  head?: ReactNode;
  actions?: ReactNode;
  Body?: (props: FilterBodyPartProps) => ReactNode;
}

export interface FilterBodyPartProps {
  children: ReactNode;
}

type FrameLayout = Pick<FieldFilterProps, "head" | "actions" | "Body">;

interface FilterFrameProps extends ControlState, FrameLayout {
  field: BaseFieldDef;
  filterDef?: GridFilter;
  ops: FilterOpOption[];
  filter: Filter | null;
  onFilterChange: (filter: Filter | null) => void;
  loadOptions?: LoadOptions;
  valueLabels?: Record<string, string>;
  onOptionPick?: (option: FieldOption) => void;
}

interface ListEditorProps extends EditorProps {
  filterDef?: GridFilter;
  labelled?: boolean;
  ops: FilterOpOption[];
  loadOptions?: LoadOptions;
  valueLabels?: Record<string, string>;
  onOptionPick?: (option: FieldOption) => void;
}

function ListEditor(props: ListEditorProps) {
  const { field, op, filter, onFilterChange, filterDef } = props;
  const values = filter && "values" in filter ? filter.values : [];
  const list = {
    field,
    values,
    disabled: props.disabled,
    multiple: true,
    blank:
      values.includes(null) ||
      (op === "in" && field.nullable === true && field.type !== "array"),
    onValuesChange: (next: (string | null)[]) =>
      onFilterChange(
        next.length > 0
          ? ({ field: field.key, op, values: next } as Filter)
          : null,
      ),
  };
  const { loadOptions } = props;
  const control = filterDef?.control;
  if (control === "toggle") {
    return <ToggleEditor {...list} />;
  }
  const searched =
    loadOptions !== undefined && (control === "combobox" || !field.options);
  if (!searched) {
    return <ChoiceEditor {...list} />;
  }
  return (
    <LookupFilter
      {...list}
      loadOptions={loadOptions}
      valueLabels={props.valueLabels}
      onOptionPick={props.onOptionPick}
    />
  );
}

function findOpenOp(ops: FilterOpOption[], op: FilterOp): FilterOp | null {
  return ops.some((item) => item.op === op && !item.disabled) ? op : null;
}

function DateRangeEditor(props: ListEditorProps) {
  return <DatePresets {...props} between={findOpenOp(props.ops, "between")} />;
}

// The presets sit beside between only: a preset is in_period, which not between cannot hold.
function PairEditor(props: ListEditorProps) {
  if (
    isDateType(props.field.type) &&
    props.op === "between" &&
    findOpenOp(props.ops, "in_period")
  ) {
    return <DateRangeEditor {...props} />;
  }
  if (isDateType(props.field.type)) {
    return <DatePair {...props} />;
  }
  return <NumberPair {...props} />;
}

function OneEditor(props: EditorProps) {
  if (resolveFilterType(props.field) === "text") {
    return <TextOne {...props} />;
  }
  if (isDateType(props.field.type)) {
    return <DateOne {...props} />;
  }
  return <NumberOne {...props} />;
}

function ValueEditor(props: ListEditorProps) {
  if (props.filterDef?.control === "switch") {
    return <SwitchEditor {...props} />;
  }
  if (props.filterDef?.control === "slider") {
    return <SliderEditor {...props} filterDef={props.filterDef} />;
  }
  switch (getFilterValueType(props.op)) {
    case "blank":
      return null;
    case "list":
      return <ListEditor {...props} />;
    case "period":
      return <DateRangeEditor {...props} />;
    case "between":
      return <PairEditor {...props} />;
    case "value":
      return <OneEditor {...props} />;
  }
}

interface OpMenuProps extends ControlState {
  field: BaseFieldDef;
  ops: FilterOpOption[];
  op: FilterOp;
  onOpChange: (op: FilterOp) => void;
}

function OpReason({ item }: { item: FilterOpOption }) {
  if (!item.disabled || !item.reason) {
    return null;
  }
  return (
    <span className="qg-option-reason" data-option-reason>
      <bdi>{item.reason}</bdi>
    </span>
  );
}

function OpMenu({ field, ops, op, disabled, reason, onOpChange }: OpMenuProps) {
  const format = useFormat();
  if (ops.length < 2) {
    return null;
  }
  const opLabel = formatOpLabel(format, field, op);
  return (
    <Menu>
      <MenuTrigger
        className="qg-op"
        aria-label={format("filter-operator", {
          label: field.label,
          op: opLabel,
        })}
        disabled={disabled}
        focusableWhenDisabled
        title={reason ?? undefined}
        aria-description={reason ?? undefined}
        data-filter={`${field.key}.op`}
        data-op={op}
      >
        <bdi>{opLabel}</bdi>
        <ChevronDownIcon size={12} />
      </MenuTrigger>
      <MenuContent align="start" data-part="op-menu">
        <MenuRadioGroup
          value={op}
          onValueChange={(next: string) => {
            const chosen = ops.find((item) => item.op === next);
            if (chosen && !chosen.disabled) {
              onOpChange(chosen.op);
            }
          }}
        >
          {ops.map((item) => (
            <MenuRadioItem
              key={item.op}
              value={item.op}
              disabled={item.disabled}
              closeOnSelect
              title={item.disabled ? (item.reason ?? undefined) : undefined}
              data-option={item.op}
            >
              <MenuItemIndicator />
              <span className="qg-menu-item-text">
                <bdi>{formatOpLabel(format, field, item.op)}</bdi>
                <OpReason item={item} />
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

interface FilterBodyProps {
  Body: FieldFilterProps["Body"];
  reason: string | null | undefined;
  children: ReactNode;
}

function FilterBodyInner({ reason, children }: FilterBodyProps) {
  return (
    <div className="qg-filter-body" title={reason ?? undefined}>
      {children}
    </div>
  );
}

function FilterBody(props: FilterBodyProps) {
  const { Body } = props;
  if (!Body) {
    return <FilterBodyInner {...props} />;
  }
  return (
    <Body>
      <FilterBodyInner {...props} />
    </Body>
  );
}

interface FilterHeadingProps {
  head: ReactNode;
  field: BaseFieldDef;
  filterDef?: GridFilter;
}

function FilterHeading({ head, field, filterDef }: FilterHeadingProps) {
  if (head !== undefined) {
    return head;
  }
  if (filterDef?.control === "switch") {
    return null;
  }
  return (
    <bdi className="qg-filter-label" data-filter-label={field.key}>
      {field.label}
    </bdi>
  );
}

function FilterFrame(props: FilterFrameProps) {
  const { field, ops, filter, disabled, reason, onFilterChange } = props;
  const [picked, setPicked] = useState<FilterOp | null>(null);
  const op = filter?.op ?? picked ?? resolveStartingOp(field, ops);
  const listed = ops.some((item) => item.op === op)
    ? ops
    : [...ops, { op, disabled: true }];
  const current = listed.find((item) => item.op === op);
  const chooseOp = (next: FilterOp) => {
    setPicked(next);
    if (getFilterValueType(next) === "blank") {
      onFilterChange({ field: field.key, op: next } as Filter);
      return;
    }
    if (filter) {
      onFilterChange(convertFilter(filter, next));
    }
  };
  return (
    <div
      className="qg-filter-control"
      data-field={field.key}
      data-type={resolveFilterType(field)}
      data-control={props.filterDef?.control}
      data-unavailable={disabled ? "" : undefined}
    >
      <div className="qg-filter-head" data-filter-head={field.key}>
        <FilterHeading
          head={props.head}
          field={field}
          filterDef={props.filterDef}
        />
        <OpMenu
          field={field}
          ops={listed}
          op={op}
          disabled={disabled}
          reason={reason}
          onOpChange={chooseOp}
        />
        {props.actions}
      </div>
      <FilterBody Body={props.Body} reason={reason}>
        <ValueEditor
          field={field}
          op={op}
          ops={listed}
          filter={filter}
          filterDef={props.filterDef}
          disabled={disabled || (current?.disabled === true && filter === null)}
          loadOptions={props.loadOptions}
          valueLabels={props.valueLabels}
          onOptionPick={props.onOptionPick}
          labelled={props.head !== undefined}
          onFilterChange={onFilterChange}
        />
      </FilterBody>
      <FieldReason reason={reason} />
    </div>
  );
}

export function useFilterOps(
  key: string,
  filterDef?: GridFilter,
): FilterOpOption[] {
  const formatGridProblem = useFormatGridProblem();
  const availability = useAvailability();
  const entries = availability.filters[key] ?? [];
  const kept = filterDef
    ? listFilterOps(
        entries.map((entry) => entry.op),
        filterDef,
      )
    : entries.map((entry) => entry.op);
  return entries
    .filter((entry) => kept.includes(entry.op))
    .map((entry) => ({
      op: entry.op,
      disabled: !entry.available,
      reason: entry.reason
        ? formatReason(formatGridProblem, entry.reason)
        : null,
    }));
}

function useFieldFilter(key: string, filterDef?: GridFilter) {
  const { dispatch } = useFilterGridActions();
  const query = useQueryState();
  const ops = useFilterOps(key, filterDef);
  const locked = useEditLock();
  const filter = getFieldFilter(query, key);
  const unavailable = filter === null && ops.every((item) => item.disabled);
  return {
    ops,
    filter,
    disabled: locked !== null || unavailable,
    reason: locked ?? (unavailable ? (ops[0]?.reason ?? null) : null),
    onFilterChange: (next: Filter | null) =>
      dispatch(
        next
          ? { type: "setFilter", filter: next, at: 0 }
          : { type: "removeFilter", field: key, at: 0 },
      ),
  };
}

export function useOfferedFilters(): Record<string, GridFilter> {
  const { def, source } = useFilterGridMeta();
  return Object.fromEntries(
    listOfferedFilters(def, source).map((filter) => [filter.field, filter]),
  );
}

function ChoiceFieldFilter({
  field,
  def: filterDef,
  ...layout
}: FieldFilterProps) {
  const format = useFormat();
  return (
    <FilterFrame
      {...layout}
      field={withBooleanOptions(field, format)}
      filterDef={filterDef}
      {...useFieldFilter(field.key, filterDef)}
    />
  );
}

function LookupFieldFilter({
  field,
  def: filterDef,
  ...layout
}: FieldFilterProps) {
  const { loadOptions, rememberLabel } = useFilterGridActions();
  const format = useFormat();
  const known = useLabelState();
  const bound = useFieldFilter(field.key, filterDef);
  const listed = withBooleanOptions(field, format);
  const local = listed.options;
  const values =
    bound.filter && "values" in bound.filter ? bound.filter.values : [];
  return (
    <FilterFrame
      {...layout}
      field={field}
      filterDef={filterDef}
      {...bound}
      loadOptions={(text, signal) =>
        local
          ? Promise.resolve(listLocalOptions(listed, text))
          : loadOptions(field.key, text, signal)
      }
      valueLabels={Object.fromEntries(
        values.flatMap((value) => {
          const label =
            value === null
              ? null
              : (local?.find((option) => option.value === value)?.label ??
                known[labelKey(field.key, value)]);
          return value !== null && label ? [[value, label]] : [];
        }),
      )}
      onOptionPick={(option: FieldOption) =>
        rememberLabel(field.key, option.value, option.label)
      }
    />
  );
}

export function FieldFilter(props: FieldFilterProps) {
  const { source } = useFilterGridMeta();
  const field = props.def
    ? resolveFilterField(props.field, props.def)
    : props.field;
  if (!isFilterOffered(props.field, source.features, props.def)) {
    return props.head ?? null;
  }
  if (isLookupField(field, props.def?.control)) {
    return <LookupFieldFilter {...props} field={field} />;
  }
  return <ChoiceFieldFilter {...props} field={field} />;
}
