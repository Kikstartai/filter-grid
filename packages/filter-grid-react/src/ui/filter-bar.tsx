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

import {
  getField,
  getFieldLabel,
  listAllowedOps,
  listFilterOps,
  listFilteredFields,
  listGridFilters,
  listSortableFields,
  resolveSortType,
  SEARCH_MAX_LENGTH,
  SEARCH_MIN_LENGTH,
  type SortDirection,
  type SortState,
  type SortType,
} from "@kikstart/filter-grid";

import {
  useFilterGridActions,
  useFilterGridMeta,
} from "../provider/filter-grid-context.tsx";
import { formatSortLabel } from "../provider/filter-grid-format.ts";
import {
  useAvailability,
  useAvailabilityState,
  useCapabilities,
  useEditLock,
  useEditMode,
  useExplain,
  useFilterChips,
  useQueryState,
} from "../provider/filter-grid-hooks.ts";
import { AddFilterMenu, resolveShownFilters } from "./add-filter-menu.tsx";
import { CombineToggle } from "./combine-toggle.tsx";
import {
  FieldFilter,
  isFilterOffered,
  toInitialFilter,
} from "./field-filter.tsx";
import { FieldFrame, toReachableState } from "./field-frame.tsx";
import type { ControlOption, ControlState } from "./fields.ts";
import { ArrowDownIcon, ArrowUpIcon, XIcon } from "./icons.tsx";
import { useFormat } from "./messages.tsx";
import { SelectOption } from "./select-option.tsx";

const THEN_MAX_LABELS = 2;

function DirectionIcon({ direction }: { direction: SortDirection }) {
  if (direction === "desc") {
    return <ArrowDownIcon />;
  }
  return <ArrowUpIcon />;
}

interface ThenByProps {
  thenOptions: ControlOption[];
  sort: SortState[];
  onSortAdd: (field: string, direction: SortDirection) => void;
  onSortRemove: (field: string) => void;
  disabled: boolean;
}

function ThenBy({
  thenOptions,
  sort: [lead, ...thenBy],
  onSortAdd,
  onSortRemove,
  disabled,
}: ThenByProps) {
  const format = useFormat();
  if (thenOptions.length === 0) {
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

interface SortOption {
  name: string;
  label: string;
  type: SortType;
}

function useSortOptions(): SortOption[] {
  const { def } = useFilterGridMeta();
  const capabilities = useCapabilities();
  return listSortableFields(def)
    .filter((field) => capabilities.sortFields.includes(field.key))
    .map((field) => ({
      name: field.key,
      label: field.label,
      type: resolveSortType(field),
    }));
}

export function SortControl() {
  const sorts = useSortOptions();
  if (sorts.length === 0) {
    return null;
  }
  return <SortFields sorts={sorts} />;
}

interface SortFieldsProps {
  sorts: SortOption[];
}

function SortFields({ sorts }: SortFieldsProps) {
  const { def } = useFilterGridMeta();
  const format = useFormat();
  const query = useQueryState();
  const capabilities = useCapabilities();
  const availability = useAvailability();
  const explain = useExplain();
  const { dispatch } = useFilterGridActions();
  const disabled = availability.sorts.length === 0;
  const sort = query.sort;
  const [{ field: value, direction }] = sort;
  const reason = disabled ? explain({ type: "sort", field: value }) : null;
  const descending = direction === "desc";
  const labelOf = (key: string) =>
    sorts.find((item) => item.name === key)?.label ??
    formatSortLabel(format, def, key);
  const listed = sorts.some((item) => item.name === value)
    ? sorts.map((item) => item.name)
    : [value, ...sorts.map((item) => item.name)];
  const options: ControlOption[] = listed.map((key) => ({
    value: key,
    label: labelOf(key),
    disabled: !availability.sorts.includes(key),
  }));
  const sortType = sorts.find((item) => item.name === value)?.type;
  const directionLabel = sortType
    ? format(`sort-directions.${sortType}.${direction}`)
    : null;
  const onSortChange = (field: string, next: SortDirection) =>
    dispatch(
      sort.length > 1 && field === value
        ? { type: "addSort", field, direction: next }
        : { type: "setSort", field, direction: next },
    );
  const thenOptions: ControlOption[] = sorts
    .map((item) => item.name)
    .filter((key) => key !== value && capabilities.thenByFields.includes(key))
    .map((key) => {
      const unavailable =
        !availability.thenBy.includes(key) &&
        !sort.some((item) => item.field === key);
      return {
        value: key,
        label: labelOf(key),
        disabled: unavailable,
        reason: unavailable ? explain({ type: "thenBy", field: key }) : null,
      };
    });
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
          directionLabel ??
          (descending ? format("descending") : format("ascending"))
        }
        data-sort="direction"
        disabled={disabled}
        onClick={() => onSortChange(value, descending ? "asc" : "desc")}
      >
        <DirectionIcon direction={direction} />
      </Button>
      <ThenBy
        thenOptions={thenOptions}
        sort={sort}
        onSortAdd={(field, next) =>
          dispatch({ type: "addSort", field, direction: next })
        }
        onSortRemove={(field) => dispatch({ type: "removeSort", field })}
        disabled={disabled}
      />
    </FieldFrame>
  );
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

interface ThenGroupProps {
  value: string | null;
  thenOptions: ControlOption[];
  thenValue: string | null;
  thenReason: string | null;
  onThenChange: (field: string | null) => void;
}

function ThenGroup({
  value,
  thenOptions,
  thenValue,
  thenReason,
  onThenChange,
}: ThenGroupProps) {
  const format = useFormat();
  if (value === null || thenOptions.length === 0) {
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

export function GroupControl() {
  const capabilities = useCapabilities();
  if (capabilities.groupFields.length === 0) {
    return null;
  }
  return <GroupFields />;
}

function GroupFields() {
  const format = useFormat();
  const { def } = useFilterGridMeta();
  const query = useQueryState();
  const capabilities = useCapabilities();
  const availability = useAvailability();
  const { dispatch } = useFilterGridActions();
  const explain = useExplain();
  const fields = capabilities.groupFields;
  const [lead = null, second = null] = query.group;
  const thenFields = fields.filter((key) => key !== lead);
  const unavailable = lead === null && availability.groups.length === 0;
  return (
    <>
      <GroupSelect
        name="group"
        label={format("group")}
        triggerLabel={format("group-by")}
        options={fields.map((key) => {
          const available = availability.groups.includes(key) || lead === key;
          return {
            value: key,
            label: getFieldLabel(def, key),
            disabled: !available,
            reason: available ? null : explain({ type: "group", field: key }),
          };
        })}
        value={lead}
        onChange={(field) => dispatch({ type: "setGroup", field })}
        disabled={unavailable}
        reason={
          unavailable ? explain({ type: "group", field: fields[0] }) : null
        }
      />
      <ThenGroup
        value={lead}
        thenOptions={thenFields.map((key) => {
          const available =
            availability.subgroups.includes(key) || second === key;
          return {
            value: key,
            label: getFieldLabel(def, key),
            disabled: !available,
            reason: available
              ? null
              : explain({ type: "subgroup", field: key }),
          };
        })}
        thenValue={second}
        thenReason={
          thenFields.length > 0
            ? explain({ type: "subgroup", field: thenFields[0] })
            : null
        }
        onThenChange={(field) => dispatch({ type: "setSubgroup", field })}
      />
    </>
  );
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

interface SearchFormProps {
  fields: string[];
}

function SearchForm({ fields }: SearchFormProps) {
  const format = useFormat();
  const { def } = useFilterGridMeta();
  const query = useQueryState();
  const { dispatch } = useFilterGridActions();
  const { available, reason } = useAvailabilityState({ type: "search" });
  const disabled = !available;
  const minLength = SEARCH_MIN_LENGTH;
  const maxLength = SEARCH_MAX_LENGTH;
  const onValueChange = (value: string) =>
    dispatch(value ? { type: "setSearch", value } : { type: "clearSearch" });
  const [draft, setDraft] = useState(query.search ?? "");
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
              fields: fields.map((key) => getFieldLabel(def, key)).join(", "),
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

export function SearchFilter() {
  const query = useQueryState();
  const { searchFields } = useCapabilities();
  if (searchFields.length === 0) {
    return null;
  }
  return <SearchForm key={query.search ?? ""} fields={searchFields} />;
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

interface ChipRemoveProps {
  chip: ChipItem;
  value?: ChipValueItem;
  onRemove: (chipId: string, valueId?: string) => void;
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

export function FilterChips() {
  const format = useFormat();
  const labelled = useFilterChips();
  const reason = useEditLock();
  const { dispatch } = useFilterGridActions();
  const chips = labelled.map(({ item }) => item);
  const onRemove = (chipId: string, valueId?: string) => {
    const chip = labelled.find(({ item }) => item.id === chipId)?.chip;
    const value =
      chip?.type === "filter"
        ? chip.values.find((item) => (item.value ?? "") === valueId)
        : undefined;
    const clear = value?.clear ?? chip?.clear;
    if (clear) {
      dispatch(clear);
    }
  };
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
        onClick={() => dispatch({ type: "reset" })}
      >
        {format("reset")}
      </Button>
    </div>
  );
}

export function DefaultFilters() {
  const { def, source } = useFilterGridMeta();
  const query = useQueryState();
  const { dispatch } = useFilterGridActions();
  const [picked, setPicked] = useState<string[] | null>(null);
  const [dropping, setDropping] = useState<string[]>([]);
  const editing = useEditMode();
  const active = listFilteredFields(query);
  const filterDefs = listGridFilters(def).filter((item) => {
    const field = getField(def, item.field);
    return (
      field !== null &&
      isFilterOffered(field, source.features, item) &&
      listFilterOps(listAllowedOps(source.capabilities, item.field), item)
        .length > 0
    );
  });
  if (dropping.some((key) => !active.includes(key))) {
    setDropping(dropping.filter((key) => active.includes(key)));
  }
  const byName = new Map(filterDefs.map((item) => [item.field, item]));
  const names = [...byName.keys()];
  const required = filterDefs
    .filter((item) => item.required)
    .map((item) => item.field);
  const base =
    picked ??
    filterDefs.filter((item) => !item.parked).map((item) => item.field);
  const shown = resolveShownFilters(
    names,
    base,
    [...required, ...active].filter((key) => !dropping.includes(key)),
  );
  if (shown.some((key) => !base.includes(key))) {
    setPicked(shown);
  }
  const changeShown = (next: string[]) => {
    const kept = [...next, ...required.filter((key) => !next.includes(key))];
    const removed = editing
      ? []
      : shown.filter((key) => !kept.includes(key) && active.includes(key));
    for (const field of removed) {
      dispatch({ type: "removeFilter", field });
    }
    const added = kept.filter((key) => !shown.includes(key));
    for (const name of added) {
      const filterDef = byName.get(name);
      const op = filterDef
        ? listFilterOps(listAllowedOps(source.capabilities, name), filterDef)[0]
        : undefined;
      const seeded =
        filterDef && op && !active.includes(name)
          ? toInitialFilter(filterDef, filterDef.operator ?? op)
          : null;
      if (seeded) {
        dispatch({ type: "setFilter", filter: seeded });
      }
    }
    setDropping(removed);
    setPicked(kept);
  };
  return (
    <>
      <SearchFilter />
      {shown.flatMap((name) => {
        const filterDef = byName.get(name);
        const field = getField(def, name);
        return filterDef && field
          ? [<FieldFilter key={name} field={field} def={filterDef} />]
          : [];
      })}
      <AddFilterMenu
        fields={filterDefs.map((item) => ({
          key: item.field,
          label: item.label,
          locked: item.required,
        }))}
        shown={shown}
        onShownChange={changeShown}
      />
      <CombineToggle />
      <SortControl />
      <GroupControl />
    </>
  );
}

export interface FilterBarProps {
  label?: string;
  children?: ReactNode;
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
      {children ?? <DefaultFilters />}
    </div>
  );
}
