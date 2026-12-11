import { listAllowedOps, type DataSourceCapabilities } from "./capabilities.ts";
import type { GridFeatures } from "./data-source.ts";
import {
  getField,
  hasFixedValues,
  type BaseFieldDef,
  type BaseGridDef,
  type FieldOption,
  type FilterControl,
} from "./grid-def.ts";
import {
  listFilterOps,
  listGridFilters,
  resolveFilterField,
  seedGridFilter,
  type GridFilter,
} from "./grid-filters.ts";
import { isListField } from "./operators.ts";
import type { QueryAction } from "./query-actions.ts";
import { normalizeFieldOptionRequest, selectOptions } from "./option-search.ts";
import { TEXT_MAX_LENGTH } from "./query-state.ts";
import { isValidSearchValue } from "./query-validate.ts";

// A combobox searches; a select lists. The def's control picks between them where the field could take either.
export function isLookupField(
  field: BaseFieldDef,
  control?: FilterControl,
): boolean {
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
  features: Pick<GridFeatures, "getOptions">,
  filter?: GridFilter,
): boolean {
  const own = filter ? resolveFilterField(field, filter) : field;
  return (
    !isLookupField(own, filter?.control) ||
    features.getOptions ||
    hasFixedValues(own)
  );
}

export interface FilterSource {
  features: Pick<GridFeatures, "getOptions">;
  capabilities: DataSourceCapabilities;
}

// The filters the bar, Add filter and the header menus offer: the def's, in its order, each one the grid can show and allow at least one operator for.
export function listOfferedFilters(
  def: BaseGridDef,
  source: FilterSource,
): GridFilter[] {
  return listGridFilters(def).filter((filter) => {
    const field = getField(def, filter.field);
    return (
      field !== null &&
      isFilterOffered(field, source.features, filter) &&
      listFilterOps(listAllowedOps(source.capabilities, field.key), filter)
        .length > 0
    );
  });
}

export function resolveShownFilters(
  allowed: string[],
  shown: string[],
  active: string[],
): string[] {
  const kept = shown.filter((key) => allowed.includes(key));
  const forced = active.filter(
    (key) => allowed.includes(key) && !kept.includes(key),
  );
  return [...kept, ...forced];
}

export function toggleShownFilter(
  shown: string[],
  key: string,
  checked: boolean,
): string[] {
  const rest = shown.filter((item) => item !== key);
  return checked ? [...rest, key] : rest;
}

export interface ShownFilters {
  offered: GridFilter[];
  picked: string[] | null;
  active: string[];
  dropping: string[];
}

function listDefShownFilters(offered: GridFilter[]): string[] {
  return offered.filter((item) => item.shown).map((item) => item.field);
}

function listRequiredFilters(offered: GridFilter[]): string[] {
  return offered.filter((item) => item.required).map((item) => item.field);
}

// Shown: the user's pick, or every filter the def marks shown, with each required and each active filter kept in view unless it is on its way out.
export function listShownFilters(state: ShownFilters): string[] {
  const required = listRequiredFilters(state.offered);
  return resolveShownFilters(
    state.offered.map((item) => item.field),
    state.picked ?? listDefShownFilters(state.offered),
    [...required, ...state.active].filter(
      (key) => !state.dropping.includes(key),
    ),
  );
}

// A filter on its way out leaves that list once its value has gone, and a filter shown outside the pick, from a URL or a chip, joins the pick so it stays in view after its value goes.
export function normalizeShownFilters(state: ShownFilters): ShownFilters {
  const kept = state.dropping.filter((key) => state.active.includes(key));
  const next =
    kept.length === state.dropping.length
      ? state
      : { ...state, dropping: kept };
  const shown = listShownFilters(next);
  const base = next.picked ?? listDefShownFilters(next.offered);
  return shown.some((key) => !base.includes(key))
    ? { ...next, picked: shown }
    : next;
}

export interface ShownChange {
  kept: string[];
  removed: string[];
  action: QueryAction | null;
}

// A filter taken out of view drops its value and one put in view seeds its initial values, all as one batch; Edit mode keeps every value.
export function planShownChange(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  state: ShownFilters,
  next: string[],
  editing: boolean,
): ShownChange {
  const shown = listShownFilters(state);
  const required = listRequiredFilters(state.offered);
  const kept = [...next, ...required.filter((key) => !next.includes(key))];
  const removed = editing
    ? []
    : shown.filter((key) => !kept.includes(key) && state.active.includes(key));
  const actions: QueryAction[] = removed.map((field) => ({
    type: "removeFilter",
    field,
  }));
  for (const key of kept.filter((item) => !shown.includes(item))) {
    const filter = state.offered.find((item) => item.field === key);
    const seeded =
      filter && !state.active.includes(key)
        ? seedGridFilter(def, filter, capabilities)
        : null;
    if (seeded) {
      actions.push({ type: "setFilter", filter: seeded });
    }
  }
  return {
    kept,
    removed,
    action: actions.length > 0 ? { type: "batch", actions } : null,
  };
}

// Options the browser already holds are matched by the rule every source matches by.
export function listLocalOptions(
  field: BaseFieldDef,
  text: string,
): FieldOption[] {
  return selectOptions(
    normalizeFieldOptionRequest(field, { query: text }),
    field.options ?? [],
  );
}

// What a submitted search box does: an empty one clears the search, a valid one sets it trimmed, and any other is refused until it is corrected.
export function normalizeSearchInput(text: string): QueryAction | null {
  const value = text.trim();
  if (value.length === 0) {
    return { type: "clearSearch" };
  }
  return isValidSearchValue(value) ? { type: "setSearch", value } : null;
}

export function normalizeTextInput(text: string): string | null {
  const value = text.trim().slice(0, TEXT_MAX_LENGTH);
  return value.length > 0 ? value : null;
}
