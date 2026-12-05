import {
  getField,
  getFieldLabel,
  getFilterValueType,
  isFilterOp,
  isManualOrderField,
  resolveFilterType,
  type BaseGridDef,
  type ChipValue,
  type FieldChip,
  type FilterChip,
  type Problem,
  type SortDirection,
  type UnavailableReason,
} from "@kikstart/filter-grid";

import type { ChipItem } from "../components/filter-bar.tsx";
import {
  formatBoolean,
  formatOpLabel,
  type Format,
} from "../components/messages.tsx";

export function formatSortLabel(
  format: Format,
  def: BaseGridDef,
  key: string,
): string {
  return isManualOrderField(def, key)
    ? format("manual-order")
    : getFieldLabel(def, key);
}

export function formatReason(
  format: Format,
  def: BaseGridDef,
  reason: UnavailableReason,
): string {
  const label = reason.field ? formatSortLabel(format, def, reason.field) : "";
  const field = reason.field ? getField(def, reason.field) : null;
  const op = reason.op && field ? formatOpLabel(format, field, reason.op) : "";
  return format(`errors.${reason.code}`, { label, opLabel: op });
}

function formatChipValue(
  format: Format,
  value: ChipValue,
  boolean: boolean,
): string {
  if (value.value === null) {
    return format("blank-value");
  }
  return boolean ? formatBoolean(format, value.value) : (value.text ?? "");
}

function formatFieldChip(
  format: Format,
  def: BaseGridDef,
  chip: FieldChip,
  label: string,
): string {
  const field = getField(def, chip.field);
  const opCode = chip.op;
  const op = field ? formatOpLabel(format, field, opCode) : opCode;
  const text = field !== null && resolveFilterType(field) === "text";
  const [first = null, second = null] = chip.operands.map((operand) =>
    operand !== null && text
      ? format("chip-text", { value: operand })
      : operand,
  );
  switch (getFilterValueType(chip.op)) {
    case "list":
      return format("chip-list", { label, op, opCode });
    case "blank":
      return format("chip-none", { label, op, opCode });
    case "between":
      return format("chip-pair", {
        label,
        op,
        opCode,
        min: first ?? format("chip-open-end"),
        max: second ?? format("chip-open-end"),
      });
    case "period":
      return format("chip-one", {
        label,
        op,
        opCode,
        value: chip.preset ? format(`date-presets.${chip.preset}`) : "",
      });
    case "value":
      return format("chip-one", { label, op, opCode, value: first ?? "" });
  }
}

function formatArrow(direction: SortDirection): string {
  return direction === "asc" ? "↑" : "↓";
}

export function formatChip(
  format: Format,
  def: BaseGridDef,
  chip: FilterChip,
): ChipItem {
  const label =
    "field" in chip
      ? formatSortLabel(format, def, chip.field)
      : format("search-filter");
  const removable = chip.clear !== null;
  switch (chip.type) {
    case "filter": {
      const boolean = getField(def, chip.field)?.type === "boolean";
      const listed = getFilterValueType(chip.op) === "list";
      return {
        id: chip.id,
        type: chip.type,
        label: formatFieldChip(format, def, chip, label),
        values: listed
          ? chip.values.map((value) => ({
              id: value.value ?? "",
              label: formatChipValue(format, value, boolean),
            }))
          : undefined,
        removable,
      };
    }
    case "combine":
      return {
        id: chip.id,
        type: chip.type,
        label: format("chip-match-any"),
        removable,
      };
    case "group":
      return {
        id: chip.id,
        type: chip.type,
        label:
          chip.id === "subgroup"
            ? format("chip-then-group", { label })
            : format("chip-group", { label }),
        removable,
      };
    case "search":
      return {
        id: chip.id,
        type: chip.type,
        label: format("chip-search", { value: chip.value }),
        removable,
      };
    case "sort":
      return {
        id: chip.id,
        type: chip.type,
        label: chip.sort
          .map((sort, at) =>
            format(at === 0 ? "chip-sort" : "chip-sort-then", {
              label: formatSortLabel(format, def, sort.field),
              direction: formatArrow(sort.direction),
            }),
          )
          .join(""),
        removable,
      };
  }
}

// A refusal names its field by key, the one thing a server knows; the user reads the field's label.
export function nameProblem(
  format: Format,
  def: BaseGridDef,
  problem: Problem,
): Problem {
  const { field: key, op } = problem.params;
  const field = typeof key === "string" ? getField(def, key) : null;
  if (!field) {
    return problem;
  }
  const opLabel =
    typeof op === "string" && isFilterOp(op)
      ? formatOpLabel(format, field, op)
      : op;
  return {
    ...problem,
    params: {
      ...problem.params,
      label: getFieldLabel(def, field.key),
      ...(opLabel === undefined ? {} : { opLabel }),
    },
  };
}
