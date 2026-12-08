import type { DataSourceCapabilities } from "./capabilities.ts";
import type { BaseGridDef, Sort } from "./grid-def.ts";
import { withRequiredFilters } from "./grid-filters.ts";
import { listUserCapabilities } from "./literal-filters.ts";
import type { Problem } from "./problems.ts";
import { validateUserQuery } from "./query-actions.ts";
import type { Combinator, Filter, QueryState } from "./query-state.ts";
import type { GridLayout } from "./query-store.ts";
import { normalizeViewName, type ViewNameProblem } from "./saved-views.ts";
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

// The store completes every query with the required filters, so a preset is held to the query the store would hold after applying it.
export function toPresetQuery(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  preset: PresetViewDef,
): QueryState {
  return withRequiredFilters(
    def,
    {
      filters: preset.filters ?? [],
      combine: preset.combine ?? "and",
      search: preset.search ?? null,
      sort: preset.sort ?? def.defaultSort,
      group: [],
      cursor: null,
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
      toPresetQuery(def, capabilities, preset),
    ) === null
  );
}

export function listPresetViews(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
): PresetViewDef[] {
  return (def.views ?? []).filter((preset) =>
    isPresetAllowed(def, capabilities, preset),
  );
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
  query: QueryState,
  layout: GridLayout,
): boolean {
  return (
    encodeViewState(def, capabilities, query, layout) !==
    encodePresetView(def, capabilities, preset, layout)
  );
}

export function getMatchingPreset(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  query: QueryState,
  layout: GridLayout,
): PresetViewDef | null {
  return (
    listPresetViews(def, capabilities).find(
      (preset) => !isPresetModified(def, capabilities, preset, query, layout),
    ) ?? null
  );
}

function isBlank(value: unknown): boolean {
  return typeof value !== "string" || value.trim() === "";
}

// A preset the URL would write in another form, such as a value listed twice, would read Modified the moment it is applied and never match on load.
function isCanonicalPreset(
  def: BaseGridDef,
  capabilities: DataSourceCapabilities,
  preset: PresetViewDef,
): boolean {
  const encoded = encodePresetView(def, capabilities, preset, "table");
  const read = readUrlState(def, capabilities, encoded);
  return encodeViewState(def, capabilities, read.query, "table") === encoded;
}

function isInvalidPreset(
  def: BaseGridDef,
  preset: PresetViewDef,
  at: number,
  presets: PresetViewDef[],
): boolean {
  const capabilities = listUserCapabilities(def);
  return (
    isBlank(preset.id) ||
    isBlank(preset.label) ||
    presets.findIndex((other) => other.id === preset.id) !== at ||
    !isPresetAllowed(def, capabilities, preset) ||
    !isCanonicalPreset(def, capabilities, preset)
  );
}

function namePreset(preset: PresetViewDef): string {
  return isBlank(preset.label) ? String(preset.id) : preset.label;
}

// A preset is held to the same rule as a query read from the URL, against everything the def offers.
export function validatePresetViews(def: BaseGridDef): Problem | null {
  const presets = def.views ?? [];
  const invalid = presets.find((preset, at) =>
    isInvalidPreset(def, preset, at, presets),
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
  const wanted = normalizeViewName(name).toLowerCase();
  return presets.some(
    (preset) => normalizeViewName(preset.label).toLowerCase() === wanted,
  )
    ? "view_name_taken"
    : null;
}
