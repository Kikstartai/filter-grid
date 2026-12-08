import type { DataSourceCapabilities } from "./capabilities.ts";
import type { BaseGridDef, Sort } from "./grid-def.ts";
import { withRequiredFilters } from "./grid-filters.ts";
import { listUserCapabilities } from "./literal-filters.ts";
import type { Problem } from "./problems.ts";
import { defaultQuery, validateUserQuery } from "./query-actions.ts";
import type { Combinator, Filter, QueryState } from "./query-state.ts";
import { DEFAULT_LAYOUT, type GridLayout } from "./query-store.ts";
import { isSameViewName, type ViewNameProblem } from "./saved-views.ts";
import { encodeViewState, readUrlState } from "./url-state.ts";

export interface PresetViewDef {
  id: string;
  label: string;
  filters?: Filter[];
  combine?: Combinator;
  sort?: Sort[];
  search?: string;
}

export type AppliedViewType = "preset" | "saved";

export interface AppliedView {
  type: AppliedViewType;
  id: string;
}

export function isSameAppliedView(
  a: AppliedView | null,
  b: AppliedView | null,
): boolean {
  return a?.type === b?.type && a?.id === b?.id;
}

function toRawPresetQuery(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  preset: PresetViewDef,
): QueryState {
  return withRequiredFilters(
    def,
    {
      ...defaultQuery(def),
      filters: preset.filters ?? [],
      combine: preset.combine ?? "and",
      search: preset.search ?? null,
      sort: preset.sort ?? def.defaultSort,
    },
    capabilities,
  );
}

function isPresetAllowed(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  preset: PresetViewDef,
): boolean {
  return (
    validateUserQuery(
      def,
      capabilities,
      toRawPresetQuery(def, capabilities, preset),
    ) === null
  );
}

const presetQueries = new WeakMap<
  PresetViewDef,
  WeakMap<DataSourceCapabilities, QueryState>
>();

// A preset is the query the store holds after applying it: completed with the required filters, then read back through the URL, so a value listed twice still matches its preset.
export function toPresetQuery(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  preset: PresetViewDef,
): QueryState {
  const known = presetQueries.get(preset) ?? new WeakMap();
  presetQueries.set(preset, known);
  const held = known.get(capabilities);
  if (held) {
    return held;
  }
  const raw = toRawPresetQuery(def, capabilities, preset);
  const { query } = readUrlState(
    def,
    capabilities,
    encodeViewState(def, capabilities, raw, DEFAULT_LAYOUT),
  );
  known.set(capabilities, query);
  return query;
}

const offered = new WeakMap<
  DataSourceCapabilities,
  WeakMap<BaseGridDef, PresetViewDef[]>
>();

export function listPresetViews(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
): PresetViewDef[] {
  const known = offered.get(capabilities) ?? new WeakMap();
  offered.set(capabilities, known);
  const held = known.get(def);
  if (held) {
    return held;
  }
  const presets = (def.views ?? []).filter((preset) =>
    isPresetAllowed(def, capabilities, preset),
  );
  known.set(def, presets);
  return presets;
}

export function getPresetView(
  presets: PresetViewDef[],
  id: string | null,
): PresetViewDef | null {
  return presets.find((preset) => preset.id === id) ?? null;
}

// The current layout is encoded on both sides, so applying a preset keeps the layout and a layout change alone never marks it modified.
export function encodePresetView(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  preset: PresetViewDef,
  layout: GridLayout,
): string {
  return encodeViewState(
    def,
    capabilities,
    toPresetQuery(def, capabilities, preset),
    layout,
  );
}

export function isPresetModified(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  preset: PresetViewDef,
  current: string,
  layout: GridLayout,
): boolean {
  return encodePresetView(def, capabilities, preset, layout) !== current;
}

export function getMatchingPreset(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  current: string,
  layout: GridLayout,
): PresetViewDef | null {
  return (
    listPresetViews(def, capabilities).find(
      (preset) => !isPresetModified(def, capabilities, preset, current, layout),
    ) ?? null
  );
}

function isBlank(value: unknown): boolean {
  return typeof value !== "string" || value.trim() === "";
}

function isInvalidPreset(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  preset: PresetViewDef,
  at: number,
  presets: PresetViewDef[],
): boolean {
  return (
    isBlank(preset.id) ||
    isBlank(preset.label) ||
    presets.findIndex((other) => other.id === preset.id) !== at ||
    !isPresetAllowed(def, capabilities, preset)
  );
}

function namePreset(preset: PresetViewDef): string {
  return isBlank(preset.label) ? String(preset.id) : preset.label;
}

// A preset is held to the same rule as a query read from the URL, against everything the def offers.
export function validatePresetViews(def: BaseGridDef): Problem | null {
  const presets = def.views ?? [];
  const capabilities = listUserCapabilities(def);
  const invalid = presets.find((preset, at) =>
    isInvalidPreset(def, capabilities, preset, at, presets),
  );
  if (invalid === undefined) {
    return null;
  }
  return {
    code: "invalid_view",
    params: { grid: def.id, view: namePreset(invalid) },
  };
}

export function validatePresetName(
  presets: PresetViewDef[],
  name: string,
): ViewNameProblem | null {
  return presets.some((preset) => isSameViewName(preset.label, name))
    ? "view_name_taken"
    : null;
}
