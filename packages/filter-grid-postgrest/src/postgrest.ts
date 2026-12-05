import {
  getField,
  getSortField,
  isCombineOr,
  isPointBounds,
  listGridCapabilities,
  listReadFields,
  listSearchFields,
  readRowKey,
  resolveFilterType,
  resolveKeyField,
  SourceError,
  toFilterBounds,
  validateFilterOps,
  validateQueryValues,
  type BaseFieldDef,
  type BaseGridDef,
  type Filter,
  type FilterBounds,
  type GridRow,
  type QueryState,
  type SortDirection,
} from "@kikstart/filter-grid";

export interface PostgrestOrder {
  column: string;
  ascending: boolean;
}

// One read, as plain data: the columns, one logic tree that holds every condition, the order and the limit.
export interface PostgrestRead {
  select: string;
  where: string | null;
  order: PostgrestOrder[];
  limit: number | null;
}

const COLUMN = /^[a-z_][a-z0-9_]*$/;
const CURSOR_PARTS_MAX = 8;

export function column(name: string): string {
  if (!COLUMN.test(name)) {
    throw new Error(`"${name}" is not a plain column name`);
  }
  return name;
}

// A value is always double-quoted, so a comma, a dot, a colon or a parenthesis in it never ends the term.
export function quote(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function list(values: string[]): string {
  return `(${values.map(quote).join(",")})`;
}

function arrayLiteral(values: string[]): string {
  return `{${values.map(quote).join(",")}}`;
}

// The pattern's own wildcards are escaped, so a percent sign or an underscore in what the user typed is plain text.
function likePattern(value: string, before: boolean, after: boolean): string {
  const escaped = value.replace(/[\\%_]/g, (match) => `\\${match}`);
  return quote(`${before ? "*" : ""}${escaped}${after ? "*" : ""}`);
}

function and(parts: string[]): string {
  return parts.length === 1 ? parts[0] : `and(${parts.join(",")})`;
}

function or(parts: string[]): string {
  return parts.length === 1 ? parts[0] : `or(${parts.join(",")})`;
}

function requireField(def: BaseGridDef, key: string): BaseFieldDef {
  const field = getField(def, key);
  if (!field) {
    throw new SourceError("unknown_field", { field: key });
  }
  return field;
}

export function validateRead(def: BaseGridDef, query: QueryState): void {
  const problem =
    validateFilterOps(def, query) ?? validateQueryValues(def, query);
  if (problem) {
    throw new SourceError(problem.code, problem.params);
  }
  const blank = query.sort.find((sort) => getField(def, sort.field)?.nullable);
  if (blank) {
    throw new SourceError("sort_nullable", { field: blank.field });
  }
  if (!listGridCapabilities(def).allows(query)) {
    throw new SourceError("invalid_query");
  }
}

function keepBlank(field: BaseFieldDef, name: string, parts: string[]): string {
  return or(field.nullable ? [...parts, `${name}.is.null`] : parts);
}

// An excluded range is the two sides outside it, never a negation, so each side stays a plain comparison.
function boundsTerm(field: BaseFieldDef, bounds: FilterBounds): string {
  const name = column(field.key);
  if (isPointBounds(bounds) && bounds.min !== null) {
    const value = quote(bounds.min);
    return bounds.outside
      ? keepBlank(field, name, [`${name}.neq.${value}`])
      : `${name}.eq.${value}`;
  }
  const parts: string[] = [];
  if (bounds.min !== null) {
    const inside = bounds.minOpen ? "gt" : "gte";
    const outside = bounds.minOpen ? "lte" : "lt";
    parts.push(
      `${name}.${bounds.outside ? outside : inside}.${quote(bounds.min)}`,
    );
  }
  if (bounds.max !== null) {
    const inside = bounds.maxOpen ? "lt" : "lte";
    const outside = bounds.maxOpen ? "gte" : "gt";
    parts.push(
      `${name}.${bounds.outside ? outside : inside}.${quote(bounds.max)}`,
    );
  }
  return bounds.outside ? keepBlank(field, name, parts) : and(parts);
}

function textTerm(field: BaseFieldDef, filter: Filter): string {
  const name = column(field.key);
  const value = "value" in filter ? filter.value.trim() : "";
  switch (filter.op) {
    case "eq":
      return `${name}.eq.${quote(value)}`;
    case "neq":
      return keepBlank(field, name, [`${name}.neq.${quote(value)}`]);
    case "contains":
      return `${name}.ilike.${likePattern(value, true, true)}`;
    case "not_contains":
      return keepBlank(field, name, [
        `${name}.not.ilike.${likePattern(value, true, true)}`,
      ]);
    case "starts_with":
      return `${name}.ilike.${likePattern(value, false, true)}`;
    case "ends_with":
      return `${name}.ilike.${likePattern(value, true, false)}`;
    default:
      throw new SourceError("invalid_op", {
        field: filter.field,
        op: filter.op,
      });
  }
}

function listReal(values: (string | null)[]): string[] {
  return values.flatMap((value) => (value === null ? [] : [value]));
}

function blankTerm(field: BaseFieldDef): string {
  const name = column(field.key);
  return field.type === "array"
    ? `or(${name}.is.null,${name}.eq.{})`
    : `${name}.is.null`;
}

function anyOfTerm(field: BaseFieldDef, values: (string | null)[]): string {
  const name = column(field.key);
  const real = listReal(values);
  if (real.length === 0) {
    return blankTerm(field);
  }
  const blank = real.length < values.length ? [blankTerm(field)] : [];
  const match =
    field.type === "array"
      ? `${name}.ov.${arrayLiteral(real)}`
      : `${name}.in.${list(real)}`;
  return or([match, ...blank]);
}

function noneOfTerm(field: BaseFieldDef, values: (string | null)[]): string {
  const name = column(field.key);
  const real = listReal(values);
  const keepsBlank = real.length === values.length;
  if (real.length === 0) {
    return field.type === "array"
      ? `and(${name}.not.is.null,${name}.neq.{})`
      : `${name}.not.is.null`;
  }
  if (field.type === "array") {
    const outside = `${name}.not.ov.${arrayLiteral(real)}`;
    if (!keepsBlank) {
      return `and(${outside},${name}.neq.{})`;
    }
    return keepBlank(field, name, [outside]);
  }
  const outside = `${name}.not.in.${list(real)}`;
  return keepsBlank ? keepBlank(field, name, [outside]) : outside;
}

function filterTerm(def: BaseGridDef, filter: Filter): string {
  const field = requireField(def, filter.field);
  const name = column(field.key);
  switch (filter.op) {
    case "blank":
      return blankTerm(field);
    case "not_blank":
      return `${name}.not.is.null`;
    case "in":
      return anyOfTerm(field, filter.values);
    case "none_of":
      return noneOfTerm(field, filter.values);
    case "all_of":
      return `${name}.cs.${arrayLiteral(listReal(filter.values))}`;
    default: {
      const bounds =
        resolveFilterType(field) === "text" ? null : toFilterBounds(filter);
      return bounds ? boundsTerm(field, bounds) : textTerm(field, filter);
    }
  }
}

// PostgREST matches one column at a time, so the search tries each text search field on its own.
function searchTerm(def: BaseGridDef, search: string): string | null {
  const fields = listSearchFields(def)
    .map((key) => requireField(def, key))
    .filter((field) => field.type === "text" || field.type === "enum");
  if (fields.length === 0) {
    return null;
  }
  const pattern = likePattern(search.trim(), true, true);
  return or(fields.map((field) => `${column(field.key)}.ilike.${pattern}`));
}

export function listConditions(def: BaseGridDef, query: QueryState): string[] {
  validateRead(def, query);
  const terms = query.filters.map((item) => filterTerm(def, item));
  const conditions =
    isCombineOr(query) && terms.length > 0 ? [or(terms)] : terms;
  const search = query.search === null ? null : searchTerm(def, query.search);
  return search ? [...conditions, search] : conditions;
}

export function toWhere(conditions: string[]): string | null {
  return conditions.length === 0 ? null : and(conditions);
}

export function selectColumns(def: BaseGridDef): string {
  return listReadFields(def)
    .map((field) => column(field.key))
    .join(",");
}

interface OrderKey {
  field: BaseFieldDef;
  direction: SortDirection;
}

function listOrderKeys(def: BaseGridDef, query: QueryState): OrderKey[] {
  const keyField = requireField(def, resolveKeyField(def));
  const sorted = query.sort.map((sort) => ({
    field: getSortField(def, sort.field) ?? requireField(def, sort.field),
    direction: sort.direction,
  }));
  const direction = query.sort[0]?.direction ?? "asc";
  return [...sorted, { field: keyField, direction }];
}

function encodeBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join(
    "",
  );
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function decodeBase64Url(raw: string): string {
  const binary = atob(raw.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(
    Uint8Array.from(binary, (char) => char.charCodeAt(0)),
  );
}

export function encodeCursor(values: string[]): string {
  return encodeBase64Url(JSON.stringify(values));
}

export function decodeCursor(raw: string): string[] | null {
  try {
    const parsed: unknown = JSON.parse(decodeBase64Url(raw));
    if (
      !Array.isArray(parsed) ||
      parsed.length < 1 ||
      parsed.length > CURSOR_PARTS_MAX ||
      !parsed.every((part) => typeof part === "string")
    ) {
      return null;
    }
    return parsed as string[];
  } catch {
    return null;
  }
}

// Past the last row means past it on the first key, or equal there and past it on the rest, nested to the key.
function keysetTerm(keys: OrderKey[], values: string[]): string {
  return keys.reduceRight((rest, key, at) => {
    const name = column(key.field.key);
    const beyond = `${name}.${key.direction === "asc" ? "gt" : "lt"}.${quote(values[at])}`;
    return rest === ""
      ? beyond
      : `or(${beyond},and(${name}.eq.${quote(values[at])},${rest}))`;
  }, "");
}

export function buildPageRead(
  def: BaseGridDef,
  query: QueryState,
  limit: number,
): PostgrestRead {
  const conditions = listConditions(def, query);
  const keys = listOrderKeys(def, query);
  if (query.cursor) {
    const values = decodeCursor(query.cursor);
    if (!values || values.length !== keys.length) {
      throw new SourceError("invalid_cursor");
    }
    conditions.push(keysetTerm(keys, values));
  }
  return {
    select: selectColumns(def),
    where: toWhere(conditions),
    order: keys.map((key) => ({
      column: column(key.field.key),
      ascending: key.direction === "asc",
    })),
    limit: limit + 1,
  };
}

export function toNextCursor(
  def: BaseGridDef,
  query: QueryState,
  row: GridRow,
): string {
  const values = query.sort.map((sort) => {
    const value = row[sort.field];
    if (value === null || value === undefined) {
      throw new Error(`sort column ${sort.field} is missing from the row`);
    }
    return String(value);
  });
  return encodeCursor([...values, readRowKey(def, row)]);
}

export function sumAlias(field: string): string {
  return `${column(field)}_sum`;
}

function sumList(def: BaseGridDef): string[] {
  return (def.totalFields ?? []).map(
    (key) => `${sumAlias(key)}:${column(key)}.sum()`,
  );
}

export function buildTotalRead(
  def: BaseGridDef,
  query: QueryState,
): PostgrestRead {
  return {
    select: ["count()", ...sumList(def)].join(","),
    where: toWhere(listConditions(def, query)),
    order: [],
    limit: null,
  };
}

// Each field is counted under the other filters and never its own, so a facet shows what picking another of its values would give.
export function buildFacetRead(
  def: BaseGridDef,
  query: QueryState,
  key: string,
): PostgrestRead {
  const others: QueryState = {
    ...query,
    filters: query.filters.filter((item) => item.field !== key),
    group: [],
    cursor: null,
  };
  return {
    select: [`value:${column(key)}`, "count()", ...sumList(def)].join(","),
    where: toWhere(listConditions(def, others)),
    order: [],
    limit: null,
  };
}

function labelColumn(def: BaseGridDef, key: string, alias: string): string[] {
  const field = requireField(def, key);
  return field.lookup
    ? [`${alias}:${column(field.lookup.labelField)}.min()`]
    : [];
}

export function buildGroupRead(
  def: BaseGridDef,
  query: QueryState,
): PostgrestRead {
  const [key, subkey] = query.group;
  if (key === undefined) {
    throw new SourceError("invalid_value", { field: "group" });
  }
  const levels =
    subkey === undefined
      ? [`value:${column(key)}`, ...labelColumn(def, key, "label")]
      : [
          `value:${column(key)}`,
          `subvalue:${column(subkey)}`,
          ...labelColumn(def, key, "label"),
          ...labelColumn(def, subkey, "sublabel"),
        ];
  return {
    select: [...levels, "count()", ...sumList(def)].join(","),
    where: toWhere(listConditions(def, { ...query, group: [], cursor: null })),
    order: [],
    limit: null,
  };
}

export interface PostgrestLookup {
  relation: string;
  value: string;
  label: string;
  order?: string;
}

export interface PostgrestOptionRead {
  relation: string;
  select: string;
  where: string | null;
  order: string;
  limit: number;
}

export const OPTION_LIMIT = 20;
const OPTION_TEXT_MIN = 2;
const OPTION_TEXT_MAX = 80;

// The filter goes through a logic tree, the one place PostgREST reads a quoted value; a known value reads its own label; a typed text of two or more characters matches the label anywhere; anything shorter lists the first options in order.
export function buildOptionRead(
  lookup: PostgrestLookup,
  search: { value?: string; query?: string },
): PostgrestOptionRead {
  const value = column(lookup.value);
  const label = column(lookup.label);
  const base = {
    relation: lookup.relation,
    select: `value:${value},label:${label}`,
    order: column(lookup.order ?? lookup.label),
  };
  if (search.value !== undefined) {
    return { ...base, where: `${value}.eq.${quote(search.value)}`, limit: 1 };
  }
  const text = (search.query ?? "").trim().slice(0, OPTION_TEXT_MAX);
  if (text.length < OPTION_TEXT_MIN) {
    return { ...base, where: null, limit: OPTION_LIMIT };
  }
  return {
    ...base,
    where: `${label}.ilike.${likePattern(text, true, true)}`,
    limit: OPTION_LIMIT,
  };
}
