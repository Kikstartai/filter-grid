import { isGroupField } from "./capabilities.ts";
import type { FilterOp } from "./operators.ts";
import type { Problem } from "./problems.ts";

export const FIELD_TYPES = [
  "id",
  "text",
  "enum",
  "integer",
  "decimal",
  "money",
  "boolean",
  "date",
  "datetime",
  "array",
] as const;

export type FieldType = (typeof FIELD_TYPES)[number];

export type SortDirection = "asc" | "desc";

export type GridValue = string | number | boolean | string[] | null;

export type GridRow = Record<string, GridValue>;

export const FIELD_RENDERS = ["text", "badge", "list"] as const;

export type FieldRender = (typeof FIELD_RENDERS)[number];

export const FIELD_TONES = [
  "neutral",
  "info",
  "success",
  "warning",
  "danger",
] as const;

export type FieldTone = (typeof FIELD_TONES)[number];

export interface FieldOption {
  value: string;
  label: string;
}

export interface FieldLookup {
  labelField: string;
}

export interface BaseFieldDef {
  key: string;
  label: string;
  type: FieldType;
  nullable?: boolean;
  options?: FieldOption[];
  lookup?: FieldLookup;
  maxValues?: number;
  currency?: string;
  digitGrouping?: boolean;
  width?: number;
  pinned?: boolean;
  hidden?: boolean;
  wrap?: boolean;
  render?: FieldRender;
  tones?: Record<string, FieldTone>;
}

export const FILTER_CONTROLS = [
  "text",
  "number",
  "date",
  "select",
  "combobox",
] as const;

export type FilterControl = (typeof FILTER_CONTROLS)[number];

export interface FilterDef {
  field: string;
  label?: string;
  control?: FilterControl;
  operator?: FilterOp;
  parked?: boolean;
  required?: boolean;
  initialValues?: string[];
}

export interface Sort {
  field: string;
  direction: SortDirection;
}

export interface BaseGridDef<F extends BaseFieldDef = BaseFieldDef> {
  id: string;
  fields: F[];
  filters?: (string | FilterDef)[];
  sorts?: string[];
  groups?: string[];
  defaultSort: Sort[];
  laneField?: string;
  totalFields?: string[];
  searchFields?: string[];
  reorderField?: string;
  key?: string;
}

export const DEFAULT_KEY_FIELD = "id";

export function resolveKeyField(def: { key?: string }): string {
  return def.key ?? DEFAULT_KEY_FIELD;
}

export function readRowKey(def: { key?: string }, row: GridRow): string {
  return String(row[resolveKeyField(def)]);
}
export const DEFAULT_MAX_VALUES = 20;

export function getField<F extends BaseFieldDef>(
  def: BaseGridDef<F>,
  key: string,
): F | null {
  return def.fields.find((field) => field.key === key) ?? null;
}

export function getLaneField<F extends BaseFieldDef>(
  def: BaseGridDef<F>,
): F | null {
  return def.laneField ? getField(def, def.laneField) : null;
}

export function getReorderField(def: BaseGridDef): BaseFieldDef | null {
  const key = def.reorderField;
  if (key === undefined || getField(def, key) !== null) {
    return null;
  }
  return { key, label: key, type: "decimal", hidden: true };
}

export function listReadFields(def: BaseGridDef): BaseFieldDef[] {
  const reorder = getReorderField(def);
  return reorder ? [...def.fields, reorder] : def.fields;
}

export function isManualOrderField(def: BaseGridDef, key: string): boolean {
  return def.reorderField === key && getField(def, key) === null;
}

export function getSortField(
  def: BaseGridDef,
  key: string,
): BaseFieldDef | null {
  return (
    getField(def, key) ??
    (def.reorderField === key ? getReorderField(def) : null)
  );
}

export function getFieldLabel(def: BaseGridDef, key: string): string {
  return getField(def, key)?.label ?? key;
}

const SEARCH_TYPES: FieldType[] = [
  "text",
  "enum",
  "integer",
  "decimal",
  "money",
];

export function listSearchFields(def: BaseGridDef): string[] {
  return def.searchFields ?? [];
}

// A field key is a URL key, a PostgREST column and, with `_sum`, a Postgres alias of at most 63 bytes, so it is one plain lowercase name.
export const FIELD_KEY = /^[a-z_][a-z0-9_]{0,58}$/;

export function isFieldKey(name: string): boolean {
  return FIELD_KEY.test(name);
}

// Every source matches a word against one field at a time, by contains on text and by equality on a number, so a field no word can match that way is refused when a source is made rather than silently skipped.
function findUnsearchable(def: BaseGridDef): string | undefined {
  return listSearchFields(def).find((key) => {
    const field = getField(def, key);
    return !field || !SEARCH_TYPES.includes(field.type);
  });
}

function findUngroupable(def: BaseGridDef): string | undefined {
  const groups = def.groups ?? [];
  return groups.find((key, at) => {
    const field = getField(def, key);
    return !field || !isGroupField(field) || groups.indexOf(key) !== at;
  });
}

// Every source checks its def here once, when it is made: each field key against the one rule, then the search fields, then the group fields.
export function validateGridDef(def: BaseGridDef): Problem | null {
  const named = def.fields.find((field) => !isFieldKey(field.key));
  if (named) {
    return {
      code: "invalid_field_key",
      params: { grid: def.id, field: named.key },
    };
  }
  const unsearchable = findUnsearchable(def);
  if (unsearchable !== undefined) {
    return {
      code: "invalid_search_field",
      params: { grid: def.id, field: unsearchable },
    };
  }
  const ungroupable = findUngroupable(def);
  return ungroupable === undefined
    ? null
    : {
        code: "invalid_group_field",
        params: { grid: def.id, field: ungroupable },
      };
}

export function listFacetFields<F extends BaseFieldDef>(
  def: BaseGridDef<F>,
): F[] {
  return def.fields.filter((field) => field.options !== undefined);
}

// A list field's facet filters but is never counted: a row holding several values sits in several buckets, and no source counts that in one plain grouped read.
export function isCountedFacetField(field: BaseFieldDef): boolean {
  return field.options !== undefined && field.type !== "array";
}

export function listCountedFacetFields<F extends BaseFieldDef>(
  def: BaseGridDef<F>,
): F[] {
  return def.fields.filter(isCountedFacetField);
}

export function listTotalFields<F extends BaseFieldDef>(
  def: BaseGridDef<F>,
): F[] {
  return (def.totalFields ?? []).flatMap((key) => getField(def, key) ?? []);
}

const RANGE_TYPES: FieldType[] = [
  "integer",
  "decimal",
  "money",
  "date",
  "datetime",
];

const DATE_TYPES: FieldType[] = ["date", "datetime"];
const NUMBER_TYPES: FieldType[] = ["integer", "decimal", "money"];

export function isRangeType(type: FieldType): boolean {
  return RANGE_TYPES.includes(type);
}

export function isDateType(type: FieldType): boolean {
  return DATE_TYPES.includes(type);
}

export function isNumberType(type: FieldType): boolean {
  return NUMBER_TYPES.includes(type);
}

// A text field may hold an empty text, which is as blank as a missing value.
export function holdsText(field: BaseFieldDef): boolean {
  return field.type === "text" || field.type === "enum";
}

export function hasFixedValues(field: BaseFieldDef): boolean {
  return field.options !== undefined || field.type === "boolean";
}

export function isSameSort(a: Sort[], b: Sort[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (sort, at) =>
        sort.field === b[at].field && sort.direction === b[at].direction,
    )
  );
}

export function isDefaultSort(def: BaseGridDef, sort: Sort[]): boolean {
  return isSameSort(sort, def.defaultSort);
}

export function resolveMaxValues(field: BaseFieldDef): number {
  return field.maxValues ?? DEFAULT_MAX_VALUES;
}
