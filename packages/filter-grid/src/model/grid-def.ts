import type { FilterOp } from "./operators.ts";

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
  grouping?: boolean;
  width?: number;
  pinned?: boolean;
  hidden?: boolean;
  wrap?: boolean;
  render?: FieldRender;
  tones?: Record<string, FieldTone>;
  sortable?: boolean;
}

export const FILTER_CONTROLS = [
  "text",
  "number",
  "date",
  "select",
  "combobox",
] as const;

export type FilterControl = (typeof FILTER_CONTROLS)[number];

export interface FilterEntryDef {
  field: string;
  label?: string;
  control?: FilterControl;
  operator?: FilterOp;
  parked?: boolean;
  required?: boolean;
  initialValues?: string[];
}

export type FilterEntry = string | FilterEntryDef;

export interface SortState {
  field: string;
  direction: SortDirection;
}

export interface BaseGridDef<F extends BaseFieldDef = BaseFieldDef> {
  id: string;
  fields: F[];
  filters?: FilterEntry[];
  defaultSort: SortState[];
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

function isSearchType(type: FieldType): boolean {
  return type === "text" || type === "enum";
}

// A term must match within one field, and PostgREST matches a column only as itself, so a search field is a text or choice field and the def is refused otherwise.
export function listSearchFields(def: BaseGridDef): string[] {
  const keys = def.searchFields ?? [];
  const unsearchable = keys.find((key) => {
    const field = getField(def, key);
    return !field || !isSearchType(field.type);
  });
  if (unsearchable !== undefined) {
    throw new Error(
      `search field "${unsearchable}" is not a text or enum field of grid "${def.id}"`,
    );
  }
  return keys;
}

export function listFacetFields<F extends BaseFieldDef>(
  def: BaseGridDef<F>,
): F[] {
  return def.fields.filter(
    (field) => field.options !== undefined && field.type !== "array",
  );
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

export function hasFixedValues(field: BaseFieldDef): boolean {
  return field.options !== undefined || field.type === "boolean";
}

export function isSameSort(a: SortState[], b: SortState[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (sort, at) =>
        sort.field === b[at].field && sort.direction === b[at].direction,
    )
  );
}

export function isDefaultSort(def: BaseGridDef, sort: SortState[]): boolean {
  return isSameSort(sort, def.defaultSort);
}

export function resolveMaxValues(field: BaseFieldDef): number {
  return field.maxValues ?? DEFAULT_MAX_VALUES;
}
