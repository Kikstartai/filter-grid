"use client";

import { useState, type ReactNode } from "react";

import {
  getField,
  getFieldFilter,
  getFieldLabel,
  hasFixedValues,
  labelKey,
  listAllowedOps,
  listFilterOps,
  listFilteredFields,
  listGridFilters,
  listSortableFields,
  resolveFilterField,
  resolveFilterType,
  resolveSortType,
  SEARCH_MAX_LENGTH,
  SEARCH_MIN_LENGTH,
  toDefFilter,
  type BaseFieldDef,
  type FieldOption,
  type Filter,
  type FilterControl,
  type FilterOp,
  type GridFeatures,
  type GridFilter,
  type SortType,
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
import { useFormat, type Format } from "../components/messages.tsx";
import {
  formatReason,
  formatSortLabel,
} from "../provider/filter-grid-format.ts";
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
  useFormatGridProblem,
} from "../provider/filter-grid-hooks.ts";
import {
  useFilterGridActions,
  useFilterGridMeta,
} from "../provider/filter-grid-context.tsx";

export interface FieldFilterProps {
  field: BaseFieldDef;
  def?: GridFilter;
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

function toInitialFilter(filterDef: GridFilter, op: FilterOp): Filter | null {
  const values = filterDef.initialValues;
  if (values.length === 0) {
    return null;
  }
  return toDefFilter(filterDef.field, op, values);
}

export function useFieldFilter(key: string, filterDef?: GridFilter) {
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

function withBooleanOptions(field: BaseFieldDef, format: Format): BaseFieldDef {
  if (field.type !== "boolean" || field.options) {
    return field;
  }
  return {
    ...field,
    options: [
      { value: "true", label: format("boolean-true") },
      { value: "false", label: format("boolean-false") },
    ],
  };
}

function isListField(field: BaseFieldDef): boolean {
  const filterType = resolveFilterType(field);
  return filterType === "choice" || filterType === "array";
}

// A combobox searches; a select lists. The def's control picks between them where the field could take either.
function isLookupField(field: BaseFieldDef, control?: FilterControl): boolean {
  if (!isListField(field)) {
    return false;
  }
  if (control === "combobox") {
    return true;
  }
  return !hasFixedValues(field) && control !== "select";
}

// A search box with nothing to search has no place: without an options function a field with no values of its own is no filter, in the bar, Add filter or a header.
export function isFilterOffered(
  field: BaseFieldDef,
  features: GridFeatures,
  filterDef?: GridFilter,
): boolean {
  const own = filterDef ? resolveFilterField(field, filterDef) : field;
  return (
    !isLookupField(own, filterDef?.control) ||
    features.options ||
    hasFixedValues(own)
  );
}

function searchOptions(options: FieldOption[], text: string): FieldOption[] {
  const needle = text.trim().toLowerCase();
  return options.filter((option) =>
    option.label.toLowerCase().includes(needle),
  );
}

function BoundChoiceFilter({ field, def: filterDef }: FieldFilterProps) {
  const format = useFormat();
  return (
    <BaseFieldFilter
      field={withBooleanOptions(field, format)}
      {...useFieldFilter(field.key, filterDef)}
    />
  );
}

function BoundLookupFilter({ field, def: filterDef }: FieldFilterProps) {
  const { loadOptions, rememberLabel } = useFilterGridActions();
  const format = useFormat();
  const known = useLabelState();
  const bound = useFieldFilter(field.key, filterDef);
  const local = withBooleanOptions(field, format).options;
  const values =
    bound.filter && "values" in bound.filter ? bound.filter.values : [];
  return (
    <BaseFieldFilter
      field={field}
      control={filterDef?.control}
      {...bound}
      loadOptions={(text, signal) =>
        local
          ? Promise.resolve(searchOptions(local, text))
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
    return null;
  }
  if (isLookupField(field, props.def?.control)) {
    return <BoundLookupFilter field={field} def={props.def} />;
  }
  return <BoundChoiceFilter field={field} def={props.def} />;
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
  return <BoundSortControl sorts={sorts} />;
}

interface BoundSortControlProps {
  sorts: SortOption[];
}

function BoundSortControl({ sorts }: BoundSortControlProps) {
  const { def } = useFilterGridMeta();
  const format = useFormat();
  const query = useQueryState();
  const capabilities = useCapabilities();
  const availability = useAvailability();
  const explain = useExplain();
  const { dispatch } = useFilterGridActions();
  const available = availability.sorts.length > 0;
  const [lead] = query.sort;
  const labelOf = (key: string) =>
    sorts.find((item) => item.name === key)?.label ??
    formatSortLabel(format, def, key);
  const listed = sorts.some((item) => item.name === lead.field)
    ? sorts.map((item) => item.name)
    : [lead.field, ...sorts.map((item) => item.name)];
  const sortType = sorts.find((item) => item.name === lead.field)?.type;
  return (
    <BaseSortControl
      options={listed.map((key) => ({
        value: key,
        label: labelOf(key),
        disabled: !availability.sorts.includes(key),
      }))}
      sort={query.sort}
      directionLabels={
        sortType
          ? {
              asc: format(`sort-directions.${sortType}.asc`),
              desc: format(`sort-directions.${sortType}.desc`),
            }
          : null
      }
      onSortChange={(field, direction) =>
        dispatch(
          query.sort.length > 1 && field === lead.field
            ? { type: "addSort", field, direction }
            : { type: "setSort", field, direction },
        )
      }
      thenOptions={sorts
        .map((item) => item.name)
        .filter(
          (key) =>
            key !== lead.field && capabilities.thenByFields.includes(key),
        )
        .map((key) => {
          const unavailable =
            !availability.thenBy.includes(key) &&
            !query.sort.some((sort) => sort.field === key);
          return {
            value: key,
            label: labelOf(key),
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

function DefaultFilters() {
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
  children?: ReactNode;
}

export function FilterBar({ children }: FilterBarProps) {
  return <BaseFilterBar>{children ?? <DefaultFilters />}</BaseFilterBar>;
}

export interface FilterSidebarProps {
  side?: "start" | "end";
  label?: string;
  children?: ReactNode;
}

export function FilterSidebar({ side, label, children }: FilterSidebarProps) {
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
      {children ?? <DefaultFilters />}
    </BaseFilterSidebar>
  );
}
