import type { OptionSearch } from "./data-source.ts";
import {
  getField,
  type BaseFieldDef,
  type BaseGridDef,
  type FieldOption,
  type GridRow,
} from "./grid-def.ts";
import { createFilterTest } from "./match-row.ts";
import { SourceError } from "./problems.ts";
import type { Filter } from "./query-state.ts";
import { compareText } from "./text-order.ts";

export const OPTION_LIMIT = 20;
export const OPTION_MIN_LENGTH = 2;
export const OPTION_MAX_LENGTH = 80;

// An option row has two columns, value and label, each filtered as a field of its own.
export interface OptionRequest {
  field: BaseFieldDef;
  labelField: string;
  valueDef: BaseFieldDef;
  labelDef: BaseFieldDef;
  filters: Filter[];
  fixed: FieldOption[] | null;
  limit: number;
}

// A field with no lookup label is its own label; a list field's options are its declared ones, since a row holds many of its values.
export function normalizeOptionRequest(
  def: BaseGridDef,
  key: string,
  search: OptionSearch,
): OptionRequest {
  const field = getField(def, key);
  if (!field) {
    throw new SourceError("unknown_field", { field: key });
  }
  if (field.type === "array" && !field.options) {
    throw new SourceError("no_option_lookup", { field: key });
  }
  return normalizeFieldOptionRequest(field, search);
}

// An option is kept when its value and label are not blank and it is one of the values asked for, or its label holds the typed text.
export function normalizeFieldOptionRequest(
  field: BaseFieldDef,
  search: OptionSearch,
): OptionRequest {
  const valueType = field.type === "array" ? "enum" : field.type;
  const valueDef: BaseFieldDef = {
    ...field,
    key: "value",
    type: valueType,
    nullable: true,
  };
  const labelDef: BaseFieldDef = {
    key: "label",
    label: "label",
    type: field.lookup || field.options ? "text" : valueType,
    nullable: true,
  };
  const text = (search.query ?? "").trim().slice(0, OPTION_MAX_LENGTH);
  const values =
    search.values === undefined ? null : [...new Set(search.values)];
  const filters: Filter[] = [
    { field: "value", op: "not_blank" },
    { field: "label", op: "not_blank" },
  ];
  if (values !== null) {
    filters.push({ field: "value", op: "in", values });
  }
  if (values === null && text.length >= OPTION_MIN_LENGTH) {
    filters.push({ field: "label", op: "contains", value: text });
  }
  return {
    field,
    labelField: field.lookup?.labelField ?? field.key,
    valueDef,
    labelDef,
    filters,
    fixed: field.options ?? null,
    limit: values === null ? OPTION_LIMIT : values.length,
  };
}

export function createOptionTest(
  asked: OptionRequest,
): (option: FieldOption) => boolean {
  const tests = asked.filters.map((filter) =>
    createFilterTest(
      filter.field === "value" ? asked.valueDef : asked.labelDef,
      filter,
    ),
  );
  return (option) => {
    const row: GridRow = { value: option.value, label: option.label };
    return tests.every((test) => test(row));
  };
}

// Options are ordered by label, then value, each in text order.
export function compareOptions(a: FieldOption, b: FieldOption): number {
  return compareText(a.label, b.label) || compareText(a.value, b.value);
}

export function selectOptions(
  asked: OptionRequest,
  candidates: FieldOption[],
): FieldOption[] {
  return candidates
    .filter(createOptionTest(asked))
    .sort(compareOptions)
    .slice(0, asked.limit);
}
