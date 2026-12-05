"use client";

import { Button } from "@ui-sdk/react/button";
import { Input, InputClear, InputGroup } from "@ui-sdk/react/input";
import {
  Select,
  SelectClear,
  SelectContent,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { useState, type FormEvent, type ReactNode } from "react";

import type { SortDirection, SortState } from "@kikstart/filter-grid";

import { FieldFrame, toReachableState } from "./field-frame.tsx";
import type { ControlOption, ControlState } from "./fields.ts";
import { ArrowDownIcon, ArrowUpIcon, XIcon } from "./icons.tsx";
import { useFormat } from "./messages.tsx";
import { SelectOption } from "./select-option.tsx";

export interface SortControlProps extends ControlState {
  options: ControlOption[];
  sort: SortState[];
  onSortChange: (field: string, direction: SortDirection) => void;
  thenOptions?: ControlOption[];
  onSortAdd?: (field: string, direction: SortDirection) => void;
  onSortRemove?: (field: string) => void;
  directionLabels?: Record<SortDirection, string> | null;
}

const THEN_MAX_LABELS = 2;

function DirectionIcon({ direction }: { direction: SortDirection }) {
  if (direction === "desc") {
    return <ArrowDownIcon />;
  }
  return <ArrowUpIcon />;
}

type ThenByProps = Pick<
  SortControlProps,
  "thenOptions" | "sort" | "onSortAdd" | "onSortRemove" | "disabled"
>;

function ThenBy({
  thenOptions = [],
  sort: [lead, ...thenBy],
  onSortAdd,
  onSortRemove,
  disabled,
}: ThenByProps) {
  const format = useFormat();
  if (!onSortAdd || !onSortRemove || thenOptions.length === 0) {
    return null;
  }
  const { direction } = lead;
  const chosen = thenBy.map((sort) => sort.field);
  const labelOf = (field: string) =>
    thenOptions.find((option) => option.value === field)?.label ?? field;
  return (
    <>
      <Select
        multiple
        items={thenOptions}
        value={chosen}
        disabled={disabled}
        onValueChange={(next: string[]) => {
          chosen.filter((field) => !next.includes(field)).forEach(onSortRemove);
          next
            .filter((field) => !chosen.includes(field))
            .forEach((field) => onSortAdd(field, direction));
        }}
      >
        <SelectTrigger aria-label={format("then-by")} data-sort="then">
          <span className="qg-select-prefix">{format("then-by")}</span>
          <SelectValue
            maxLabels={THEN_MAX_LABELS}
            getMoreLabel={(count) => format("more-values", { count })}
          />
        </SelectTrigger>
        <SelectContent>
          {thenOptions.map((item) => (
            <SelectOption
              key={item.value}
              value={item.value}
              label={item.label}
              disabled={item.disabled}
              reason={item.reason}
            />
          ))}
        </SelectContent>
      </Select>
      {thenBy.map((sort) => (
        <Button
          key={sort.field}
          aria-label={format("then-by-direction", {
            label: labelOf(sort.field),
            direction:
              sort.direction === "desc"
                ? format("descending")
                : format("ascending"),
          })}
          data-sort-then={sort.field}
          data-direction={sort.direction}
          disabled={disabled}
          onClick={() =>
            onSortAdd(sort.field, sort.direction === "desc" ? "asc" : "desc")
          }
        >
          <DirectionIcon direction={sort.direction} />
        </Button>
      ))}
    </>
  );
}

export function SortControl(props: SortControlProps) {
  const { options, sort, onSortChange, disabled, reason } = props;
  const [{ field: value, direction }] = sort;
  const format = useFormat();
  const descending = direction === "desc";
  return (
    <FieldFrame
      name="sort"
      type="sort"
      label={format("sort")}
      disabled={disabled}
      reason={reason}
    >
      <Select
        items={options}
        value={value}
        disabled={disabled}
        onValueChange={(next: string | null) => {
          if (next) {
            onSortChange(next, direction);
          }
        }}
      >
        <SelectTrigger aria-label={format("sort-by")} data-sort="field">
          <span className="qg-select-prefix">{format("sort")}</span>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((item) => (
            <SelectOption
              key={item.value}
              value={item.value}
              label={item.label}
              disabled={item.disabled}
              reason={item.reason}
            />
          ))}
        </SelectContent>
      </Select>
      <Button
        aria-label={
          props.directionLabels?.[direction] ??
          (descending ? format("descending") : format("ascending"))
        }
        data-sort="direction"
        disabled={disabled}
        onClick={() => onSortChange(value, descending ? "asc" : "desc")}
      >
        <DirectionIcon direction={direction} />
      </Button>
      <ThenBy {...props} />
    </FieldFrame>
  );
}

export interface GroupControlProps extends ControlState {
  options: ControlOption[];
  value: string | null;
  onGroupChange: (field: string | null) => void;
  thenOptions?: ControlOption[];
  thenValue?: string | null;
  thenReason?: string | null;
  onThenChange?: (field: string | null) => void;
}

interface GroupSelectProps extends ControlState {
  name: string;
  label: string;
  triggerLabel: string;
  options: ControlOption[];
  value: string | null;
  onChange: (field: string | null) => void;
}

function GroupSelect({
  name,
  label,
  triggerLabel,
  options,
  value,
  onChange,
  disabled,
  reason,
}: GroupSelectProps) {
  const format = useFormat();
  const { "aria-description": description, ...reachable } = toReachableState(
    disabled,
    reason,
  );
  return (
    <FieldFrame
      name={name}
      type="group"
      label={label}
      disabled={disabled}
      reason={reason}
    >
      <Select
        items={options}
        value={value}
        {...reachable}
        placeholder={format("none")}
        onValueChange={(next: string | null) => onChange(next)}
      >
        <SelectTrigger
          aria-label={triggerLabel}
          aria-description={description}
          data-filter={name}
        >
          <span className="qg-select-prefix">{label}</span>
          <SelectValue />
        </SelectTrigger>
        <SelectClear
          className="qg-clear"
          aria-label={format("clear-field", { label })}
          data-filter-clear={name}
        >
          <XIcon size={12} />
        </SelectClear>
        <SelectContent>
          {options.map((item) => (
            <SelectOption
              key={item.value}
              value={item.value}
              label={item.label}
              disabled={item.disabled}
              reason={item.reason}
            />
          ))}
        </SelectContent>
      </Select>
    </FieldFrame>
  );
}

type ThenGroupProps = Pick<
  GroupControlProps,
  "value" | "thenOptions" | "thenValue" | "thenReason" | "onThenChange"
>;

function ThenGroup({
  value,
  thenOptions = [],
  thenValue = null,
  thenReason = null,
  onThenChange,
}: ThenGroupProps) {
  const format = useFormat();
  if (value === null || !onThenChange || thenOptions.length === 0) {
    return null;
  }
  const unavailable =
    thenValue === null && thenOptions.every((item) => item.disabled);
  return (
    <GroupSelect
      name="subgroup"
      label={format("then-group")}
      triggerLabel={format("then-group-by")}
      options={thenOptions}
      value={thenValue}
      onChange={onThenChange}
      disabled={unavailable}
      reason={unavailable ? thenReason : null}
    />
  );
}

export function GroupControl(props: GroupControlProps) {
  const format = useFormat();
  return (
    <>
      <GroupSelect
        name="group"
        label={format("group")}
        triggerLabel={format("group-by")}
        options={props.options}
        value={props.value}
        onChange={props.onGroupChange}
        disabled={props.disabled}
        reason={props.reason}
      />
      <ThenGroup {...props} />
    </>
  );
}

export interface SearchFilterProps extends ControlState {
  value: string;
  onValueChange: (value: string) => void;
  fieldLabels?: string[];
  minLength?: number;
  maxLength?: number;
}

interface SearchHintProps {
  show: boolean;
  min: number;
  max: number;
}

function SearchHint({ show, min, max }: SearchHintProps) {
  const format = useFormat();
  if (!show) {
    return null;
  }
  return (
    <span className="qg-search-hint" role="status" data-search-hint>
      {format("search-hint", { min, max })}
    </span>
  );
}

function SearchFilterForm({
  value,
  onValueChange,
  fieldLabels = [],
  minLength = 1,
  maxLength = 200,
  disabled,
  reason,
}: SearchFilterProps) {
  const format = useFormat();
  const [draft, setDraft] = useState(value);
  const [invalid, setInvalid] = useState(false);
  const apply = (text: string) => {
    const length = text.trim().length;
    if (length === 0) {
      onValueChange("");
      return;
    }
    const valid = length >= minLength && length <= maxLength;
    setInvalid(!valid);
    if (valid) {
      onValueChange(text.trim());
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    apply(draft);
  };
  return (
    <FieldFrame
      name="search"
      type="search"
      label={format("search-filter")}
      disabled={disabled}
      reason={reason}
    >
      <form className="qg-search" role="search" onSubmit={submit}>
        <InputGroup className="qg-search-group">
          <Input
            className="qg-search-input"
            type="search"
            aria-label={format("search-filter")}
            placeholder={format("search-placeholder", {
              fields: fieldLabels.join(", "),
            })}
            data-filter="search"
            value={draft}
            {...toReachableState(disabled, reason)}
            onChange={(event) => {
              setDraft(event.target.value);
              setInvalid(false);
            }}
          />
          <InputClear
            className="qg-clear"
            aria-label={format("clear-search-filter")}
            data-filter-clear="search"
            onClick={() => {
              setDraft("");
              apply("");
            }}
          >
            <XIcon size={12} />
          </InputClear>
        </InputGroup>
        <SearchHint show={invalid} min={minLength} max={maxLength} />
      </form>
    </FieldFrame>
  );
}

export function SearchFilter(props: SearchFilterProps) {
  return <SearchFilterForm key={props.value} {...props} />;
}

export interface ChipValueItem {
  id: string;
  label: string;
}

export interface ChipItem {
  id: string;
  type: string;
  label: string;
  values?: ChipValueItem[];
  removable: boolean;
}

export interface FilterChipsProps {
  chips: ChipItem[];
  onRemove: (chipId: string, valueId?: string) => void;
  onReset: () => void;
  reason?: string | null;
}

interface ChipRemoveProps {
  chip: ChipItem;
  value?: ChipValueItem;
  onRemove: FilterChipsProps["onRemove"];
  reason: string | null;
}

function ChipRemove({ chip, value, onRemove, reason }: ChipRemoveProps) {
  const format = useFormat();
  if (!chip.removable) {
    return null;
  }
  return (
    <Button
      className="qg-chip-remove"
      aria-label={format("remove-chip", {
        label: value ? `${chip.label} ${value.label}` : chip.label,
      })}
      aria-description={reason ?? undefined}
      data-chip-remove={chip.id}
      data-chip-value={value?.id}
      disabled={reason !== null}
      focusableWhenDisabled
      onClick={() => onRemove(chip.id, value?.id)}
    >
      <XIcon size={12} />
    </Button>
  );
}

function ChipBody({ chip, onRemove, reason }: Omit<ChipRemoveProps, "value">) {
  if (!chip.values) {
    return (
      <>
        <bdi>{chip.label}</bdi>
        <ChipRemove chip={chip} onRemove={onRemove} reason={reason} />
      </>
    );
  }
  return (
    <>
      <bdi>{chip.label}</bdi>
      {chip.values.map((value) => (
        <span key={value.id} className="qg-chip-value" data-value={value.id}>
          <bdi>{value.label}</bdi>
          <ChipRemove
            chip={chip}
            value={value}
            onRemove={onRemove}
            reason={reason}
          />
        </span>
      ))}
    </>
  );
}

export function FilterChips({
  chips,
  onRemove,
  onReset,
  reason = null,
}: FilterChipsProps) {
  const format = useFormat();
  const pristine = chips.every((chip) => !chip.removable);
  return (
    <div
      className="qg-chips"
      role="group"
      aria-label={format("active-filters")}
      data-part="filter-chips"
    >
      {chips.map((chip) => (
        <span
          key={chip.id}
          className="qg-chip"
          data-chip={chip.id}
          data-type={chip.type}
        >
          <ChipBody chip={chip} onRemove={onRemove} reason={reason} />
        </span>
      ))}
      <Button
        data-chips-reset
        aria-description={pristine ? undefined : (reason ?? undefined)}
        disabled={pristine || reason !== null}
        focusableWhenDisabled={!pristine}
        onClick={onReset}
      >
        {format("reset")}
      </Button>
    </div>
  );
}

export interface FilterBarProps {
  label?: string;
  children: ReactNode;
}

export function FilterBar({ label, children }: FilterBarProps) {
  const format = useFormat();
  return (
    <div
      className="qg-filter-bar"
      role="toolbar"
      aria-label={label ?? format("filters")}
      data-part="filter-bar"
    >
      {children}
    </div>
  );
}
