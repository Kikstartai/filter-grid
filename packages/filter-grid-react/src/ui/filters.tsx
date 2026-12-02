"use client";

import { useState, type ReactNode } from "react";

import {
  getFieldFilter,
  getFieldLabel,
  hasFixedValues,
  labelKey,
  listFilteredFields,
  listFilterFields,
  resolveFilterType,
  SEARCH_MAX_LENGTH,
  SEARCH_MIN_LENGTH,
  type BaseFieldDef,
  type FieldOption,
  type Filter,
} from "@kikstart/filter-grid";

import {
  AddFilterMenu,
  resolveShownFilters,
} from "../components/add-filter-menu.tsx";
import { CombineToggle as BaseCombineToggle } from "../components/combine-toggle.tsx";
import {
  FieldFilter as BaseFieldFilter,
  type FilterOpOption,
} from "../components/field-filter.tsx";
import {
  FilterBar as BaseFilterBar,
  FilterChips as BaseFilterChips,
  GroupControl as BaseGroupControl,
  SearchFilter as BaseSearchFilter,
  SortControl as BaseSortControl,
} from "../components/filter-bar.tsx";
import { FilterSidebar as BaseFilterSidebar } from "../components/filter-sidebar.tsx";
import {
  useMessages,
  type FilterGridMessages,
} from "../components/messages.tsx";
import { formatReason, formatSortLabel } from "../react/filter-grid-format.ts";
import {
  useLabelState,
  useEditLock,
  useEditMode,
  useFilterChips,
  useCapabilities,
  useExplain,
  useAvailabilityState,
  useAvailability,
  useQueryState,
} from "../react/filter-grid-hooks.ts";
import {
  useFilterGridActions,
  useFilterGridMeta,
} from "../react/filter-grid-context.tsx";

export interface FieldFilterProps {
  field: BaseFieldDef;
}

export function useFilterOps(key: string): FilterOpOption[] {
  const { def } = useFilterGridMeta();
  const messages = useMessages();
  const availability = useAvailability();
  return (availability.filters[key] ?? []).map((entry) => ({
    op: entry.op,
    disabled: !entry.available,
    reason: entry.reason ? formatReason(messages, def, entry.reason) : null,
  }));
}

export function useFieldFilter(key: string) {
  const { dispatch } = useFilterGridActions();
  const query = useQueryState();
  const ops = useFilterOps(key);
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

function withBooleanOptions(
  field: BaseFieldDef,
  messages: FilterGridMessages,
): BaseFieldDef {
  if (field.type !== "boolean" || field.options) {
    return field;
  }
  return {
    ...field,
    options: [
      { value: "true", label: messages.booleanTrue },
      { value: "false", label: messages.booleanFalse },
    ],
  };
}

function isLookupField(field: BaseFieldDef): boolean {
  const filterType = resolveFilterType(field);
  return (
    (filterType === "choice" || filterType === "array") &&
    !hasFixedValues(field)
  );
}

function BoundChoiceFilter({ field }: FieldFilterProps) {
  const messages = useMessages();
  return (
    <BaseFieldFilter
      field={withBooleanOptions(field, messages)}
      {...useFieldFilter(field.key)}
    />
  );
}

function BoundLookupFilter({ field }: FieldFilterProps) {
  const { loadOptions, rememberLabel } = useFilterGridActions();
  const known = useLabelState();
  const bound = useFieldFilter(field.key);
  const values =
    bound.filter && "values" in bound.filter ? bound.filter.values : [];
  return (
    <BaseFieldFilter
      field={field}
      {...bound}
      loadOptions={(text, signal) => loadOptions(field.key, text, signal)}
      valueLabels={Object.fromEntries(
        values.flatMap((value) => {
          const label =
            value === null ? null : known[labelKey(field.key, value)];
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
  if (isLookupField(props.field)) {
    return <BoundLookupFilter {...props} />;
  }
  return <BoundChoiceFilter {...props} />;
}

export function SortControl() {
  const { def } = useFilterGridMeta();
  const messages = useMessages();
  const query = useQueryState();
  const capabilities = useCapabilities();
  const availability = useAvailability();
  const explain = useExplain();
  const { dispatch } = useFilterGridActions();
  const available = availability.sorts.length > 0;
  const [lead] = query.sort;
  return (
    <BaseSortControl
      options={capabilities.sortFields.map((key) => ({
        value: key,
        label: formatSortLabel(messages, def, key),
        disabled: !availability.sorts.includes(key),
      }))}
      sort={query.sort}
      onSortChange={(field, direction) =>
        dispatch(
          query.sort.length > 1 && field === lead.field
            ? { type: "addSort", field, direction }
            : { type: "setSort", field, direction },
        )
      }
      thenOptions={capabilities.thenByFields
        .filter((key) => key !== lead.field)
        .map((key) => {
          const unavailable =
            !availability.thenBy.includes(key) &&
            !query.sort.some((sort) => sort.field === key);
          return {
            value: key,
            label: getFieldLabel(def, key),
            disabled: unavailable,
            reason: unavailable
              ? explain({ type: "thenBy", field: key })
              : null,
          };
        })}
      onSortAdd={(field, direction) =>
        dispatch({ type: "addSort", field, direction })
      }
      onSortRemove={(field) => dispatch({ type: "removeSort", field })}
      disabled={!available}
      reason={available ? null : explain({ type: "sort", field: lead.field })}
    />
  );
}

export function GroupControl() {
  const { def } = useFilterGridMeta();
  const query = useQueryState();
  const capabilities = useCapabilities();
  const availability = useAvailability();
  const { dispatch } = useFilterGridActions();
  const explain = useExplain();
  const fields = capabilities.groupFields;
  if (fields.length === 0) {
    return null;
  }
  const [lead = null, second = null] = query.group;
  const thenFields = capabilities.groupFields.filter((key) => key !== lead);
  const unavailable = lead === null && availability.groups.length === 0;
  return (
    <BaseGroupControl
      disabled={unavailable}
      reason={unavailable ? explain({ type: "group", field: fields[0] }) : null}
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
      onGroupChange={(field) => dispatch({ type: "setGroup", field })}
      thenOptions={thenFields.map((key) => {
        const available =
          availability.subgroups.includes(key) || second === key;
        return {
          value: key,
          label: getFieldLabel(def, key),
          disabled: !available,
          reason: available ? null : explain({ type: "subgroup", field: key }),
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
  );
}

export function SearchFilter() {
  const { def } = useFilterGridMeta();
  const query = useQueryState();
  const capabilities = useCapabilities();
  const { dispatch } = useFilterGridActions();
  const { available, reason } = useAvailabilityState({ type: "search" });
  const fields = capabilities.searchFields;
  if (fields.length === 0) {
    return null;
  }
  return (
    <BaseSearchFilter
      value={query.search ?? ""}
      onValueChange={(value) =>
        dispatch(value ? { type: "setSearch", value } : { type: "clearSearch" })
      }
      fieldLabels={fields.map((key) => getFieldLabel(def, key))}
      minLength={SEARCH_MIN_LENGTH}
      maxLength={SEARCH_MAX_LENGTH}
      disabled={!available}
      reason={reason}
    />
  );
}

export function CombineToggle() {
  const { source } = useFilterGridMeta();
  const query = useQueryState();
  const { dispatch } = useFilterGridActions();
  const { available, reason } = useAvailabilityState({ type: "combine" });
  if (!source.capabilities.combineOr) {
    return null;
  }
  return (
    <BaseCombineToggle
      value={query.combine}
      onValueChange={(combine) => dispatch({ type: "setCombine", combine })}
      disabled={!available}
      reason={reason}
    />
  );
}

export function FilterChips() {
  const chips = useFilterChips();
  const { dispatch } = useFilterGridActions();
  return (
    <BaseFilterChips
      chips={chips.map(({ item }) => item)}
      reason={useEditLock()}
      onRemove={(chipId, valueId) => {
        const chip = chips.find(({ item }) => item.id === chipId)?.chip;
        const value =
          chip?.type === "filter"
            ? chip.values.find((item) => (item.value ?? "") === valueId)
            : undefined;
        const clear = value?.clear ?? chip?.clear;
        if (clear) {
          dispatch(clear);
        }
      }}
      onReset={() => dispatch({ type: "reset" })}
    />
  );
}

interface DefaultFiltersProps {
  fields?: string[];
}

function DefaultFilters({ fields }: DefaultFiltersProps) {
  const { def, source } = useFilterGridMeta();
  const query = useQueryState();
  const { dispatch } = useFilterGridActions();
  const [picked, setPicked] = useState<string[] | null>(null);
  const [dropping, setDropping] = useState<string[]>([]);
  const editing = useEditMode();
  const allowed = listFilterFields(def, source.capabilities);
  const active = listFilteredFields(query);
  if (dropping.some((key) => !active.includes(key))) {
    setDropping(dropping.filter((key) => active.includes(key)));
  }
  const byKey = new Map(allowed.map((field) => [field.key, field]));
  const allowedKeys = [...byKey.keys()];
  const base = picked ?? fields?.filter((key) => byKey.has(key)) ?? allowedKeys;
  const shown = resolveShownFilters(
    allowedKeys,
    base,
    active.filter((key) => !dropping.includes(key)),
  );
  if (shown.some((key) => !base.includes(key))) {
    setPicked(shown);
  }
  const changeShown = (next: string[]) => {
    const removed = editing
      ? []
      : shown.filter((key) => !next.includes(key) && active.includes(key));
    for (const field of removed) {
      dispatch({ type: "removeFilter", field });
    }
    setDropping(removed);
    setPicked(next);
  };
  return (
    <>
      <SearchFilter />
      {shown.flatMap((key) => {
        const field = byKey.get(key);
        return field ? [<FieldFilter key={key} field={field} />] : [];
      })}
      <AddFilterMenu
        fields={allowed}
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
  fields?: string[];
  children?: ReactNode;
}

export function FilterBar({ fields, children }: FilterBarProps) {
  return (
    <BaseFilterBar>
      {children ?? <DefaultFilters fields={fields} />}
    </BaseFilterBar>
  );
}

export interface FilterSidebarProps {
  side?: "start" | "end";
  label?: string;
  fields?: string[];
  children?: ReactNode;
}

export function FilterSidebar({
  side,
  label,
  fields,
  children,
}: FilterSidebarProps) {
  const { dispatch } = useFilterGridActions();
  const chips = useFilterChips();
  return (
    <BaseFilterSidebar
      side={side}
      label={label}
      activeCount={chips.filter(({ chip }) => chip.clear !== null).length}
      onReset={() => dispatch({ type: "reset" })}
      reason={useEditLock()}
    >
      {children ?? <DefaultFilters fields={fields} />}
    </BaseFilterSidebar>
  );
}
