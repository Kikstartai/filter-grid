import {
  getField,
  getFieldLabel,
  getFilterValueType,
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
  formatProblemMessage,
  type FilterGridMessages,
} from "../components/messages.tsx";

export function formatSortLabel(
  messages: FilterGridMessages,
  def: BaseGridDef,
  key: string,
): string {
  return isManualOrderField(def, key)
    ? messages.manualOrder
    : getFieldLabel(def, key);
}

export function formatReason(
  messages: FilterGridMessages,
  def: BaseGridDef,
  reason: UnavailableReason,
): string {
  const label = reason.field
    ? formatSortLabel(messages, def, reason.field)
    : "";
  const field = reason.field ? getField(def, reason.field) : null;
  const op =
    reason.op && field ? formatOpLabel(messages, field, reason.op) : "";
  return messages.reasons[reason.code]({ label, op });
}

function formatChipValue(
  messages: FilterGridMessages,
  value: ChipValue,
  boolean: boolean,
): string {
  if (value.value === null) {
    return messages.blankValue;
  }
  return boolean ? formatBoolean(messages, value.value) : (value.text ?? "");
}

function formatFieldChip(
  messages: FilterGridMessages,
  def: BaseGridDef,
  chip: FieldChip,
  label: string,
): string {
  const field = getField(def, chip.field);
  const op = field ? formatOpLabel(messages, field, chip.op) : chip.op;
  const text = field !== null && resolveFilterType(field) === "text";
  const [first = null, second = null] = chip.operands.map((operand) =>
    operand !== null && text ? messages.chipText({ value: operand }) : operand,
  );
  switch (getFilterValueType(chip.op)) {
    case "list":
      return messages.chipList({ label, op });
    case "blank":
      return messages.chipNone({ label, op });
    case "between":
      return messages.chipPair({ label, op, min: first, max: second });
    case "period":
      return messages.chipOne({
        label,
        op,
        value: chip.preset ? messages.datePresets[chip.preset] : "",
      });
    case "value":
      return messages.chipOne({ label, op, value: first ?? "" });
  }
}

function formatArrow(direction: SortDirection): string {
  return direction === "asc" ? "↑" : "↓";
}

export function formatChip(
  messages: FilterGridMessages,
  def: BaseGridDef,
  chip: FilterChip,
): ChipItem {
  const label =
    "field" in chip
      ? formatSortLabel(messages, def, chip.field)
      : messages.searchFilter;
  const removable = chip.clear !== null;
  switch (chip.type) {
    case "filter": {
      const boolean = getField(def, chip.field)?.type === "boolean";
      const listed = getFilterValueType(chip.op) === "list";
      return {
        id: chip.id,
        type: chip.type,
        label: formatFieldChip(messages, def, chip, label),
        values: listed
          ? chip.values.map((value) => ({
              id: value.value ?? "",
              label: formatChipValue(messages, value, boolean),
            }))
          : undefined,
        removable,
      };
    }
    case "combine":
      return {
        id: chip.id,
        type: chip.type,
        label: messages.chipMatchAny,
        removable,
      };
    case "group":
      return {
        id: chip.id,
        type: chip.type,
        label:
          chip.id === "subgroup"
            ? messages.chipThenGroup({ label })
            : messages.chipGroup({ label }),
        removable,
      };
    case "search":
      return {
        id: chip.id,
        type: chip.type,
        label: messages.chipSearch({ value: chip.value }),
        removable,
      };
    case "sort":
      return {
        id: chip.id,
        type: chip.type,
        label: chip.sort
          .map((sort, at) =>
            (at === 0 ? messages.chipSort : messages.chipSortThen)({
              label: formatSortLabel(messages, def, sort.field),
              direction: formatArrow(sort.direction),
            }),
          )
          .join(""),
        removable,
      };
  }
}

// A refusal names its field by key, the one thing a server knows; the user reads the field's label.
export function formatGridProblem(
  messages: FilterGridMessages,
  def: BaseGridDef,
  problem: Problem,
  locale: string,
): string {
  const field = problem.params.field;
  const named =
    typeof field === "string" && getField(def, field)
      ? {
          ...problem,
          params: { ...problem.params, field: getFieldLabel(def, field) },
        }
      : problem;
  return formatProblemMessage(messages, named, locale);
}
