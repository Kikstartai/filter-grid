import {
  getField,
  getSortField,
  isIndexEnforced,
  isBaseIndex,
  listGridIndexes,
  listSortIndexes,
  resolveKeyField,
  type BaseFieldDef,
  type IndexDef,
  type IndexedGridDef,
  type SortIndexDef,
} from "./grid-def.ts";
import {
  indexId,
  isOverlapField,
  isTextField,
  listIndexedFields,
} from "./indexes.ts";
import type { Problem, ProblemParams } from "./problems.ts";
import { SORT_MAX } from "./query-state.ts";

export const INDEX_RULE_CODES = [
  "index_unknown_field",
  "index_duplicate",
  "index_nullable_sort",
  "index_no_sort",
  "index_sort_is_filter",
  "index_array_sort",
  "index_array_filter",
  "index_sort_repeats",
  "index_order_too_long",
  "index_not_text",
  "index_not_array",
  "default_sort_empty",
  "default_sort_mixed_direction",
  "default_sort_no_index",
] as const;

export type IndexRuleCode = (typeof INDEX_RULE_CODES)[number];

export interface IndexProblem extends Problem {
  code: IndexRuleCode;
}

type FieldTest = (field: BaseFieldDef) => boolean;

interface Validation {
  def: IndexedGridDef;
  problems: IndexProblem[];
}

function report(
  validation: Validation,
  code: IndexRuleCode,
  params: ProblemParams,
): void {
  validation.problems.push({ code, params });
}

function getKnownField(
  validation: Validation,
  key: string,
  path: string,
): BaseFieldDef | null {
  const field = getField(validation.def, key);
  if (!field) {
    report(validation, "index_unknown_field", { path, field: key });
  }
  return field;
}

function reportRepeats(
  validation: Validation,
  keys: string[],
  path: string,
): void {
  for (const [at, key] of keys.entries()) {
    if (keys.indexOf(key) !== at) {
      report(validation, "index_duplicate", {
        path: `${path}.${at}`,
        value: key,
      });
    }
  }
}

function validateSortColumns(
  validation: Validation,
  index: SortIndexDef,
  path: string,
): void {
  if (index.sort.length === 0) {
    report(validation, "index_no_sort", { path: `${path}.sort` });
  }
  for (const [at, key] of index.sort.entries()) {
    const params = { path: `${path}.sort.${at}`, field: key };
    const field =
      getSortField(validation.def, key) ??
      getKnownField(validation, key, params.path);
    if (!field) {
      continue;
    }
    if (field.nullable) {
      report(validation, "index_nullable_sort", params);
    }
    if (isOverlapField(field)) {
      report(validation, "index_array_sort", params);
    }
    if (index.filter.includes(key)) {
      report(validation, "index_sort_is_filter", params);
    }
    if (at > 0 && key === resolveKeyField(validation.def)) {
      report(validation, "index_sort_repeats", params);
    }
  }
  reportRepeats(validation, index.sort, `${path}.sort`);
  if (index.sort.length > SORT_MAX) {
    report(validation, "index_order_too_long", {
      path: `${path}.sort`,
      max: SORT_MAX,
    });
  }
}

function validateFilterColumns(
  validation: Validation,
  index: SortIndexDef,
  path: string,
): void {
  for (const [at, key] of index.filter.entries()) {
    const columnPath = `${path}.filter.${at}`;
    const field = getKnownField(validation, key, columnPath);
    if (field && isOverlapField(field)) {
      report(validation, "index_array_filter", {
        path: columnPath,
        field: key,
      });
    }
  }
  reportRepeats(validation, index.filter, `${path}.filter`);
}

function validateOwnIndex(
  validation: Validation,
  key: string,
  path: string,
  fits: FieldTest,
  code: IndexRuleCode,
): void {
  const field = getKnownField(validation, key, path);
  if (field && !fits(field)) {
    report(validation, code, { path, field: key });
  }
}

function validateIndex(
  validation: Validation,
  index: IndexDef,
  path: string,
): void {
  if ("text" in index) {
    validateOwnIndex(
      validation,
      index.text,
      `${path}.text`,
      isTextField,
      "index_not_text",
    );
    return;
  }
  if ("array" in index) {
    validateOwnIndex(
      validation,
      index.array,
      `${path}.array`,
      isOverlapField,
      "index_not_array",
    );
    return;
  }
  validateSortColumns(validation, index, path);
  validateFilterColumns(validation, index, path);
}

// On a server grid the default order is read from one index with no filter, and one btree read gives every column the direction of the first.
export function validateDefaultSort(def: IndexedGridDef): IndexProblem[] {
  const validation: Validation = { def, problems: [] };
  const path = "defaultSort";
  const sorts = def.defaultSort;
  if (sorts.length === 0) {
    report(validation, "default_sort_empty", { path });
    return validation.problems;
  }
  const fields = sorts.map((sort) => sort.field);
  for (const [at, key] of fields.entries()) {
    if (!getSortField(validation.def, key)) {
      getKnownField(validation, key, `${path}.${at}`);
    }
  }
  reportRepeats(validation, fields, path);
  if (sorts.length > SORT_MAX) {
    report(validation, "index_order_too_long", { path, max: SORT_MAX });
  }
  const [lead] = sorts;
  const turned = sorts.find((sort) => sort.direction !== lead.direction);
  if (turned) {
    report(validation, "default_sort_mixed_direction", {
      path,
      field: turned.field,
    });
    return validation.problems;
  }
  if (validation.problems.length > 0) {
    return validation.problems;
  }
  const indexes = listGridIndexes(def);
  const answered = isIndexEnforced(def)
    ? listSortIndexes(indexes).some((index) => isBaseIndex(index, fields))
    : fields.every((key) => listIndexedFields(indexes).includes(key));
  if (!answered) {
    report(validation, "default_sort_no_index", {
      path,
      value: fields.join(">"),
    });
  }
  return validation.problems;
}

export function validateIndexDefs(def: IndexedGridDef): IndexProblem[] {
  const validation: Validation = { def, problems: [] };
  const seen = new Set<string>();
  for (const [at, index] of (def.indexes ?? []).entries()) {
    const path = `indexes.${at}`;
    const id = indexId(index);
    if (seen.has(id)) {
      report(validation, "index_duplicate", { path, value: id });
    }
    seen.add(id);
    validateIndex(validation, index, path);
  }
  return validation.problems;
}
