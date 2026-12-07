import { isGroupField } from "./capabilities.ts";
import {
  getField,
  isFieldKey,
  listSearchFields,
  type BaseFieldDef,
  type BaseGridDef,
  type FieldType,
} from "./grid-def.ts";
import type { Problem } from "./problems.ts";

const SEARCH_TYPES: FieldType[] = [
  "text",
  "enum",
  "integer",
  "decimal",
  "money",
];

function isSearchField(field: BaseFieldDef): boolean {
  return SEARCH_TYPES.includes(field.type);
}

function findInvalidKey(
  def: BaseGridDef,
  keys: string[],
  isValid: (field: BaseFieldDef) => boolean,
): string | undefined {
  return keys.find((key) => {
    const field = getField(def, key);
    return !field || !isValid(field);
  });
}

function findRepeatedKey(keys: string[]): string | undefined {
  const seen = new Set<string>();
  return keys.find((key) => seen.size === seen.add(key).size);
}

function toFieldProblem(
  def: BaseGridDef,
  code: string,
  field: string,
): Problem {
  return { code, params: { grid: def.id, field } };
}

// Every source checks its def here once, when it is made: each field key against the one rule, then the search fields, whose every word a source matches against one field at a time, by contains on text and by equality on a number, then the group fields.
export function validateGridDef(def: BaseGridDef): Problem | null {
  const named = def.fields.find((field) => !isFieldKey(field.key));
  if (named) {
    return toFieldProblem(def, "invalid_field_key", named.key);
  }
  const unsearchable = findInvalidKey(
    def,
    listSearchFields(def),
    isSearchField,
  );
  if (unsearchable !== undefined) {
    return toFieldProblem(def, "invalid_search_field", unsearchable);
  }
  const groups = def.groups ?? [];
  const ungroupable =
    findInvalidKey(def, groups, isGroupField) ?? findRepeatedKey(groups);
  if (ungroupable !== undefined) {
    return toFieldProblem(def, "invalid_group_field", ungroupable);
  }
  return null;
}
