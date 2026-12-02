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
}

export interface SortState {
  field: string;
  direction: SortDirection;
}

export interface BaseGridDef<F extends BaseFieldDef = BaseFieldDef> {
  id: string;
  fields: F[];
  defaultSort: SortState[];
  enforceIndexes?: boolean;
  laneField?: string;
  totalFields?: string[];
  searchFields?: string[];
  reorderField?: string;
  key?: string;
}

// A btree over the filter columns, the sort columns and the key.
export interface SortIndexDef {
  filter: string[];
  sort: string[];
}

// A GIN trigram index on one text column.
export interface TextIndexDef {
  text: string;
}

// A GIN index on one array column.
export interface ArrayIndexDef {
  array: string;
}

export type IndexDef = SortIndexDef | TextIndexDef | ArrayIndexDef;

export interface IndexedGridDef extends BaseGridDef {
  indexes?: IndexDef[];
}

export function isIndexEnforced(def: BaseGridDef): boolean {
  return def.enforceIndexes !== false;
}

export function isSortIndex(index: IndexDef): index is SortIndexDef {
  return "sort" in index;
}

export function listSortIndexes(indexes: IndexDef[]): SortIndexDef[] {
  return indexes.filter(isSortIndex);
}

export function listTextIndexed(indexes: IndexDef[]): string[] {
  return indexes.flatMap((index) => ("text" in index ? [index.text] : []));
}

export function listArrayIndexed(indexes: IndexDef[]): string[] {
  return indexes.flatMap((index) => ("array" in index ? [index.array] : []));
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

export function isBaseIndex(index: SortIndexDef, fields: string[]): boolean {
  return (
    index.filter.length === 0 &&
    index.sort.length === fields.length &&
    index.sort.every((key, at) => key === fields[at])
  );
}

function hasSortIndex(
  indexes: IndexDef[],
  filter: string[],
  sort: string[],
): boolean {
  return listSortIndexes(indexes).some(
    (index) =>
      index.filter.length === filter.length &&
      index.filter.every((key) => filter.includes(key)) &&
      index.sort.length === sort.length &&
      index.sort.every((key, at) => key === sort[at]),
  );
}

export function listGridIndexes(def: IndexedGridDef): IndexDef[] {
  const declared = def.indexes ?? [];
  const key = getReorderField(def)?.key;
  if (key === undefined) {
    return declared;
  }
  const lane = def.laneField;
  const implied: SortIndexDef[] = [
    { filter: [], sort: [key] },
    ...(lane === undefined ? [] : [{ filter: [lane], sort: [key] }]),
  ];
  return [
    ...declared,
    ...implied.filter(
      (index) => !hasSortIndex(declared, index.filter, index.sort),
    ),
  ];
}

export function getFieldLabel(def: BaseGridDef, key: string): string {
  return getField(def, key)?.label ?? key;
}

export function listSearchFields(def: BaseGridDef): string[] {
  return def.searchFields ?? [];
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
